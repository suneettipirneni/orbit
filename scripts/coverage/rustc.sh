#!/bin/sh
# Cargo passes the real compiler as $1. Instrument workspace targets only,
# keeping third-party dependencies reusable in the normal development cache.
exec "$@" -C instrument-coverage
