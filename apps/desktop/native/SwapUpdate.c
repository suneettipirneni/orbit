// Exchange both bundles in one filesystem operation. Never delete the installed
// copy or fall back to an interruptible cross-volume copy.
#include <stdio.h>
#include <sys/attr.h>

int main(int argc, char **argv) {
    if (argc != 3) return 2;
    if (renamex_np(argv[1], argv[2], RENAME_SWAP) == 0) return 0;
    perror("Orbit update");
    return 1;
}
