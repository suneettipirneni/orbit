// Swift owns one opaque Backend per collection and serializes calls on its actor.
// Only NUL-terminated UTF-8 crosses the boundary. JSON escapes embedded NULs.
use super::{backend_error, init_backend, invoke_json, Backend, BackendInit, Message};
use std::ffi::{c_char, CStr, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};

pub(super) type Result<T, E> = std::result::Result<T, Error<E>>;
pub(super) struct Error<E> {
    message: E,
}

impl Error<String> {
    pub(super) fn new(_code: String, message: String) -> Self {
        Self { message }
    }
}

#[no_mangle]
pub extern "C" fn orbit_create() -> *mut Backend {
    let input = BackendInit {
        preferred_langs: vec!["en-US".into()],
        ..Default::default()
    };
    catch_unwind(|| init_backend(&input.encode_to_vec()))
        .ok()
        .and_then(|result| result.ok())
        .map(|backend| Box::into_raw(Box::new(Backend::new(backend))))
        .unwrap_or_default()
}

// SAFETY: The caller keeps all arguments alive for this call. The output must
// be released exactly once with orbit_free_string, including on failure.
#[no_mangle]
pub unsafe extern "C" fn orbit_call(
    backend: &Backend,
    method: *const c_char,
    input: *const c_char,
    failed: &mut bool,
) -> *mut c_char {
    let result = catch_unwind(AssertUnwindSafe(|| {
        let method = CStr::from_ptr(method).to_str().map_err(super::error)?;
        let json = CStr::from_ptr(input).to_str().map_err(super::error)?;
        if method == "DBCommand" {
            let bytes = backend
                .run_db_command_bytes(json.as_bytes())
                .map_err(backend_error)?;
            String::from_utf8(bytes).map_err(super::error)
        } else {
            invoke_json(backend, method, json)
        }
    }));
    *failed = !matches!(result, Ok(Ok(_)));
    let text = match result {
        Ok(Ok(json)) => json,
        Ok(Err(err)) => err.message,
        Err(_) => "Anki could not finish this operation.".into(),
    };
    CString::new(text).unwrap_or_default().into_raw()
}

#[no_mangle]
pub unsafe extern "C" fn orbit_free_string(value: *mut c_char) {
    drop(CString::from_raw(value));
}

#[no_mangle]
pub unsafe extern "C" fn orbit_destroy(backend: *mut Backend) {
    drop(Box::from_raw(backend));
}
