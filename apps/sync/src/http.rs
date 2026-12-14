//! Authenticate before reading request bodies and bound in-flight work,
//! including idle readers. Only health checks are public.
use crate::{
    log::Log,
    protocol::{Exchange, Page, Window},
};
use axum::{
    extract::{DefaultBodyLimit, Request, State},
    http::{header, HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};

use std::{path::PathBuf, sync::Arc, time::Duration};
use subtle::ConstantTimeEq;
use tokio::sync::Semaphore;

const MAX_BODY: usize = 8 * 1024 * 1024;

#[derive(Clone)]
struct Relay {
    authorization: Arc<String>,
    permits: Arc<Semaphore>,
}

pub fn router(log: Log, media: Log, token: &str, objects: PathBuf) -> Router {
    let relay = Relay {
        authorization: Arc::new(format!("Bearer {token}")),
        permits: Arc::new(Semaphore::new(32)),
    };
    Router::new()
        // A media backlog never sits ahead of a grade in the reader's log.
        .route("/v1/changes", post(changes).with_state(log))
        .route("/v1/media", post(changes).with_state(media))
        .route(
            "/v1/objects/{digest}",
            get(crate::snapshot::download).layer(axum::Extension(objects)),
        )
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .route_layer(middleware::from_fn_with_state(relay.clone(), authenticate))
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
}
async fn authenticate(State(relay): State<Relay>, req: Request, next: Next) -> Response {
    let supplied = req
        .headers()
        .get(header::AUTHORIZATION)
        .map(|v| v.as_bytes())
        .unwrap_or_default();
    if !bool::from(relay.authorization.as_bytes().ct_eq(supplied)) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Ok(_permit) = relay.permits.try_acquire() else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    let mut response = next.run(req).await;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

async fn changes(
    State(log): State<Log>,
    headers: HeaderMap,
    Json(input): Json<Exchange>,
) -> Result<Json<Page>, StatusCode> {
    let window =
        if input.protocol == Some(2) && headers.get("orbit-delta").is_some_and(|v| v == "1") {
            Window::Delta
        } else {
            Window::Standard
        };
    if !input.valid(window) {
        return Err(StatusCode::BAD_REQUEST);
    }
    // Never let an older client append writes that omit version claims.
    if !log.compatible(&input) {
        return Err(StatusCode::UPGRADE_REQUIRED);
    }
    // Subscribe before checking the head. No SQLite lock is held while idle.
    if input.wait && input.packets.is_empty() {
        let mut rx = log.subscribe();
        if *rx.borrow_and_update() == input.cursor {
            let _ = tokio::time::timeout(Duration::from_secs(10), rx.changed()).await;
        }
    }
    let hints = if input.protocol.is_none() {
        crate::media::Hints::parse(&headers, input.packets.len())?
    } else {
        Default::default()
    };
    tokio::task::spawn_blocking(move || log.exchange(input, window, hints))
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
        .map(Json)
}
