use anki::backend::Backend;
use napi::{Env, Error, JsError, Result, Task};

use crate::invoke_json;

pub struct BackgroundRpc {
    backend: Backend,
    method: String,
    json: String,
}

impl BackgroundRpc {
    pub fn new(backend: Backend, method: String, json: String) -> Self {
        Self {
            backend,
            method,
            json,
        }
    }
}

impl Task for BackgroundRpc {
    type Output = Result<String, String>;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        Ok(invoke_json(&self.backend, &self.method, &self.json))
    }

    fn resolve(&mut self, env: Env, output: Self::Output) -> Result<String> {
        // Construct the exception on the JS thread to preserve the backend's error code.
        output.map_err(|err| Error::from(JsError::from(err).into_unknown(env)))
    }
}
