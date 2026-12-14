//! Authenticate before reading request bodies and bound in-flight work,
//! including idle readers. Only health checks are public.
use crate::{
    log::Log,
    protocol::{Exchange, Page},
};
use axum::{
    extract::{DefaultBodyLimit, Request, State},
    http::{header, StatusCode},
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
    log: Log,
    authorization: Arc<String>,
    permits: Arc<Semaphore>,
}

pub fn router(log: Log, token: &str, objects: PathBuf) -> Router {
    let relay = Relay {
        log,
        authorization: Arc::new(format!("Bearer {token}")),
        permits: Arc::new(Semaphore::new(32)),
    };
    Router::new()
        .route("/v1/changes", post(changes))
        .route(
            "/v1/objects/{digest}",
            get(crate::snapshot::download).layer(axum::Extension(objects)),
        )
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .route_layer(middleware::from_fn_with_state(relay.clone(), authenticate))
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
        .with_state(relay)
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
    State(relay): State<Relay>,
    Json(input): Json<Exchange>,
) -> Result<Json<Page>, StatusCode> {
    if !input.valid() {
        return Err(StatusCode::BAD_REQUEST);
    }
    // Subscribe before checking the head. No SQLite lock is held while idle.
    if input.wait && input.packets.is_empty() {
        let mut rx = relay.log.subscribe();
        if *rx.borrow_and_update() == input.cursor {
            let _ = tokio::time::timeout(Duration::from_secs(10), rx.changed()).await;
        }
    }
    tokio::task::spawn_blocking(move || relay.log.exchange(input))
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
        .map(Json)
}
