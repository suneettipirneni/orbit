// SQLite passes aligned UTF-16 in native byte order. Compare Unicode scalars
// after expansion using the same pinned table as the TypeScript package reader.
#include <sqlite3ext.h>
#include <stdint.h>
#include <stddef.h>


typedef struct {
    uint32_t scalar;
    uint32_t folded[3];
} Fold;

#include "fold-table.h"

typedef struct {
    const uint16_t *text;
    int remaining;
    const uint32_t *expansion;
    int extra;
} Cursor;

static int32_t next_scalar(Cursor *cursor) {
    if (cursor->extra) {
        cursor->extra--;
        return *cursor->expansion++;
    }
    if (!cursor->remaining) return -1;
    uint32_t scalar = *cursor->text++;
    cursor->remaining--;
    if (scalar >= 0xd800 && scalar <= 0xdbff && cursor->remaining) {
        uint32_t low = *cursor->text;
        if (low >= 0xdc00 && low <= 0xdfff) {
            scalar = 0x10000 + ((scalar - 0xd800) << 10) + (low - 0xdc00);
            cursor->remaining--;
            cursor->text++;
        }
    }
    if (scalar < 128) return scalar >= 'A' && scalar <= 'Z' ? scalar + 32 : scalar;
    size_t lo = 0, hi = sizeof(folds) / sizeof(folds[0]);
    while (lo < hi) {
        size_t mid = lo + (hi - lo) / 2;
        const Fold *fold = &folds[mid];
        if (scalar < fold->scalar) hi = mid;
        else if (scalar > fold->scalar) lo = mid + 1;
        else {
            cursor->expansion = fold->folded + 1;
            cursor->extra = (fold->folded[1] != 0) + (fold->folded[2] != 0);
            return fold->folded[0];
        }
    }
    return scalar;
}

static int compare(void *unused, int len_a, const void *a, int len_b, const void *b) {
    Cursor left = {a, len_a / 2, NULL, 0}, right = {b, len_b / 2, NULL, 0};
    for (;;) {
        int32_t x = next_scalar(&left), y = next_scalar(&right);
        if (x != y) return x < y ? -1 : 1;
        if (x == -1) return 0;
    }
}

int sqlite3_orbitunicase_init(sqlite3 *db, char **error, const sqlite3_api_routines *api) {
    return api->create_collation(db, "unicase", SQLITE_UTF16_ALIGNED, NULL, compare);
}
