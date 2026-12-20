#[cfg(not(any(target_os = "ios", feature = "swift-host")))]
mod async_rpc;
mod checkpoint;
#[cfg(any(target_os = "ios", feature = "swift-host"))]
mod ios;
mod media;
mod queue_time;
mod search;
mod study;
mod sync;
#[cfg(any(target_os = "ios", feature = "swift-host"))]
use ios::{Error, Result};

use std::collections::HashMap;
use std::sync::LazyLock;

use anki::backend::{init_backend, Backend as AnkiBackend};
use anki_proto::backend::{BackendError, BackendInit};
use prost::Message;
use prost_reflect::{DescriptorPool, DynamicMessage, MethodDescriptor, SerializeOptions};
#[cfg(not(any(target_os = "ios", feature = "swift-host")))]
use {
    async_rpc::BackgroundRpc,
    napi::{
        bindgen_prelude::{AsyncTask, Buffer},
        Error, Result,
    },
    napi_derive::napi,
};

// The handle owns at most one unfinished transfer. Cloned RPC handles
// share the same job, and dropping the backend drops any uncommitted work.
#[derive(Clone)]
struct Backend {
    engine: AnkiBackend,
    preparation: sync::Preparation,
    polling: std::sync::Arc<std::sync::atomic::AtomicBool>,
    install: std::sync::Arc<std::sync::Mutex<Option<study::profile::Install>>>,
    searches: study::Searches,
    storage: std::sync::Arc<std::sync::Mutex<Option<study::Storage>>>,
    reviewer: std::sync::Arc<std::sync::Mutex<study::Reviewer>>,
}

impl Backend {
    fn new(engine: AnkiBackend) -> Self {
        Self {
            engine,
            preparation: Default::default(),
            polling: Default::default(),
            install: Default::default(),
            searches: Default::default(),
            storage: Default::default(),
            reviewer: Default::default(),
        }
    }
}

impl std::ops::Deref for Backend {
    type Target = AnkiBackend;
    fn deref(&self) -> &Self::Target {
        &self.engine
    }
}

struct Rpc {
    service: u32,
    method: u32,
    descriptor: MethodDescriptor,
}

static RPCS: LazyLock<HashMap<String, Rpc>> = LazyLock::new(|| {
    let bytes = include_bytes!(env!("DESCRIPTORS_BIN"));
    let pool = DescriptorPool::decode(bytes.as_slice()).expect("invalid build-time descriptors");
    let (_, services) = anki_proto_gen::get_services(&pool);
    let mut methods = HashMap::new();
    for service in services {
        for method in service.all_methods() {
            let name = method.proto.name().to_owned();
            let rpc = Rpc {
                service: service.index as u32,
                method: method.index as u32,
                descriptor: method.proto.clone(),
            };
            assert!(methods.insert(name, rpc).is_none(), "duplicate backend RPC");
        }
    }
    methods
});

fn error(err: impl ToString) -> Error<String> {
    Error::new("ANKI_BINDING".to_string(), err.to_string())
}

fn backend_error(bytes: Vec<u8>) -> Error<String> {
    match BackendError::decode(bytes.as_slice()) {
        Ok(err) => Error::new(
            format!("ANKI_{}", err.kind().as_str_name()),
            if err.context.is_empty() || err.message.contains(&err.context) {
                err.message
            } else {
                format!("{} ({})", err.message, err.context)
            },
        ),
        Err(err) => error(err),
    }
}

fn rpc(method: &str) -> Result<&'static Rpc, String> {
    RPCS.get(method)
        .ok_or_else(|| error(format!("Unknown Anki method {method}")))
}

fn run_rpc(backend: &Backend, rpc: &Rpc, json: &str) -> Result<Vec<u8>, String> {
    let mut reader = serde_json::Deserializer::from_str(json);
    let input = DynamicMessage::deserialize(rpc.descriptor.input(), &mut reader).map_err(error)?;
    reader.end().map_err(error)?;
    backend
        .run_service_method(rpc.service, rpc.method, &input.encode_to_vec())
        .map_err(backend_error)
}

fn invoke_json(backend: &Backend, method: &str, json: &str) -> Result<String, String> {
    if method == "OrbitSearchPage" {
        return search::page(backend, json);
    }
    if method == "OrbitProfile" {
        return study::profile::invoke(backend, json);
    }
    if method == "OrbitStudyStorage" {
        return study::configure(backend, json);
    }
    if method == "OrbitStudy" {
        return study::invoke(backend, json);
    }
    if method == "OrbitEdit" {
        return sync::edit_commands::apply(backend, json).map_err(error);
    }
    if method == "OrbitAnswerCard" {
        return sync::grade_commands::answer(backend, json).map_err(error);
    }
    if method == "OrbitStudyPatch" {
        let result = sync::apply_study_patch(backend, json).map_err(error)?;
        backend
            .reviewer
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retire();
        return Ok(result);
    }
    if method == "OrbitReviewSteps" {
        let steps = backend.orbit_review_steps().map_err(error)?;
        return Ok(serde_json::json!({ "steps": steps }).to_string());
    }
    if method == "OrbitMedia" {
        return media::invoke(json).map_err(error);
    }
    if method == "OrbitSync" {
        return sync::invoke(backend, json).map_err(error);
    }
    let rpc = rpc(method)?;
    let output = run_rpc(backend, rpc, json)?;
    let response =
        DynamicMessage::decode(rpc.descriptor.output(), output.as_slice()).map_err(error)?;
    let mut json = Vec::new();
    response
        .serialize_with_options(
            &mut serde_json::Serializer::new(&mut json),
            &SerializeOptions::new().skip_default_fields(false),
        )
        .map_err(error)?;
    if method == "Undo" {
        let receipt: serde_json::Value = serde_json::from_slice(&json).map_err(error)?;
        backend
            .reviewer
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .undo(receipt["counter"].as_u64());
        if let Some(step) = receipt["counter"].as_u64() {
            study::undo(backend, step as usize);
        }
    }
    if method == "CloseCollection" {
        *backend.storage.lock().unwrap_or_else(|e| e.into_inner()) = None;
        backend
            .reviewer
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retire();
    }
    String::from_utf8(json).map_err(error)
}

#[cfg(not(any(target_os = "ios", feature = "swift-host")))]
#[napi]
pub struct CollectionBackend {
    backend: Backend,
}

#[cfg(not(any(target_os = "ios", feature = "swift-host")))]
#[napi]
impl CollectionBackend {
    #[napi(constructor)]
    pub fn new(languages: Vec<String>) -> Result<Self, String> {
        let input = BackendInit {
            preferred_langs: languages,
            ..Default::default()
        };
        let backend = init_backend(&input.encode_to_vec()).map_err(error)?;
        Ok(Self {
            backend: Backend::new(backend),
        })
    }

    #[napi]
    pub fn invoke(&self, method: String, json: String) -> Result<String, String> {
        invoke_json(&self.backend, &method, &json)
    }

    #[napi]
    pub fn invoke_async(&self, method: String, json: String) -> AsyncTask<BackgroundRpc> {
        AsyncTask::new(BackgroundRpc::new(self.backend.clone(), method, json))
    }

    #[napi]
    pub fn invoke_raw(&self, method: String, message: Buffer) -> Result<Buffer, String> {
        let rpc = rpc(&method)?;
        self.backend
            .run_service_method(rpc.service, rpc.method, message.as_ref())
            .map(Buffer::from)
            .map_err(backend_error)
    }

    #[napi]
    pub fn db_command(&self, json: String) -> Result<String, String> {
        let bytes = self
            .backend
            .run_db_command_bytes(json.as_bytes())
            .map_err(backend_error)?;
        String::from_utf8(bytes).map_err(error)
    }
}
