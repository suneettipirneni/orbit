//! Authenticate before reading request bodies and bound in-flight work,
//! including idle readers. Only health checks are public.
//!
//! An idle request crosses two boundaries where assumptions can expire.
//!
//! ```text
//! authenticate -> subscribe -> inspect head -> wait without DB locks
//!                                                    |
//! respond <--- exchange under grant check <-----------+
//! ```
//!
//! Subscribe first so a write between observing the head and sleeping is
//! visible to the waiter. Access can change during the wait too. Recheck
//! the credential before entering the log, then recheck compatibility in
//! the transaction because another writer may have upgraded the stream.

use crate::{
    access::{self, Access, Credential, Role},
    encoding,
    log::Log,
    protocol::{Exchange, Window},
};
use axum::{
    extract::{DefaultBodyLimit, Request, State},
    http::{header, HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};

use crate::snapshot::Objects;
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;

const MAX_BODY: usize = 8 * 1024 * 1024;

#[derive(Clone)]
struct Relay {
    access: Arc<Access>,
    permits: Arc<Semaphore>,
    management: Arc<Semaphore>,
}

pub fn router(log: Log, media: Log, access: Arc<Access>, objects: Objects) -> Router {
    let relay = Relay {
        access,
        permits: Arc::new(Semaphore::new(32)),
        management: Arc::new(Semaphore::new(4)),
    };
    let auth = |role| middleware::from_fn_with_state((relay.clone(), role), authenticate);
    let service = get(access::service::inspect)
        .post(access::service::change)
        .with_state((log.clone(), media.clone()))
        .layer(DefaultBodyLimit::max(1024))
        .layer(auth(Role::Owner));
    Router::new()
        // A media backlog never sits ahead of a grade in the reader's log.
        .route("/v1/changes", post(changes).with_state(log))
        .route("/v1/media", post(changes).with_state(media))
        .route("/v1/objects/{digest}", get(crate::snapshot::download))
        .layer(axum::Extension(objects))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .route_layer(auth(Role::Device))
        .route(
            "/v1/pair",
            post(access::claim)
                .layer(DefaultBodyLimit::max(1024))
                .layer(auth(Role::Invite)),
        )
        .route(
            "/v1/sessions",
            post(access::manage)
                .layer(DefaultBodyLimit::max(1024))
                .layer(auth(Role::Owner)),
        )
        .route("/v1/service", service)
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
}
async fn authenticate(
    State((relay, role)): State<(Relay, Role)>,
    mut req: Request,
    next: Next,
) -> Response {
    // Reserve capacity for revocation even if all device polls are busy.
    let pool = if matches!(role, Role::Owner) {
        &relay.management
    } else {
        &relay.permits
    };
    let Ok(_permit) = pool.try_acquire() else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    let user = match relay.access.authenticate(req.headers(), role).await {
        Ok(user) => user,
        Err(status) => return status.into_response(),
    };
    req.extensions_mut().insert(user);
    let mut response = next.run(req).await;
    if response.status() == StatusCode::UPGRADE_REQUIRED {
        response.headers_mut().insert(
            "orbit-protocol",
            header::HeaderValue::from(u16::from(crate::log::CURRENT)),
        );
    }
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

async fn changes(
    State(log): State<Log>,
    axum::Extension(user): axum::Extension<Credential>,
    axum::Extension(objects): axum::Extension<Objects>,
    headers: HeaderMap,
    Json(mut input): Json<Exchange>,
) -> Result<Response, StatusCode> {
    let window = if input.protocol.is_some() && headers.get("orbit-delta").is_some_and(|v| v == "1")
    {
        Window::Delta
    } else {
        Window::Standard
    };
    if input.packets.len() > window.limit() || input.cursor < 0 {
        return Err(StatusCode::BAD_REQUEST);
    }
    // Never let an older client append writes that omit version claims.
    let mut rx = log.subscribe();
    let head = *rx.borrow_and_update();
    if !head.accepts(input.protocol) {
        return Err(StatusCode::UPGRADE_REQUIRED);
    }
    // Subscribe before checking the head. No SQLite lock is held while idle.
    if input.wait && input.packets.is_empty() {
        let mut access = user.subscribe();
        if head.cursor == input.cursor {
            tokio::select! {
                _ = rx.changed() => {},
                _ = access.changed() => {},
                _ = tokio::time::sleep(Duration::from_secs(10)) => {},
            }
        }
    }
    let hints = if input.protocol.is_none() {
        crate::media::Hints::parse(&headers, input.packets.len())?
    } else {
        Default::default()
    };
    // A caught-up media reader can use the otherwise empty response
    // for its next sealed seed chunk. Never replace a delta, preview or
    // upload receipt. Older clients receive the same JSON as before.
    let seed = if input.protocol.is_none() && input.packets.is_empty() && !input.wait {
        headers.get("orbit-seed").cloned()
    } else {
        None
    };
    let compact = headers
        .get("orbit-accept-packets")
        .is_some_and(|v| v == "base64");
    let (user, page) = tokio::task::spawn_blocking(move || {
        encoding::unpack(&mut input, MAX_BODY)?;
        let mut page = user.authorized(|| log.exchange(input, window, hints))?;
        if compact {
            encoding::pack(&mut page)?;
        }
        Ok::<_, StatusCode>((user, page))
    })
    .await
    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)??;
    if page.changes.is_empty() && page.preview.is_empty() {
        if let Some(id) = seed {
            let key = id.to_str().unwrap_or_default().to_owned();
            match objects.read(user, key).await {
                Ok(bytes) => return Ok(([("orbit-seed", id)], bytes).into_response()),
                Err(StatusCode::NOT_FOUND) => {}
                Err(status) => return Err(status),
            }
        }
    }
    Ok(Json(page).into_response())
}
