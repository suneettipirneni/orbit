#include <stdbool.h>

typedef struct OrbitBackend OrbitBackend;
OrbitBackend * _Nullable orbit_create(void);
char * _Nonnull orbit_call(OrbitBackend * _Nonnull backend, const char * _Nonnull method,
                           const char * _Nonnull input, bool * _Nonnull failed);
void orbit_free_string(char * _Nonnull value);
void orbit_destroy(OrbitBackend * _Nonnull backend);
