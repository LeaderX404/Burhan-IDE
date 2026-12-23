# Independent legacy compiler reference

This is the previous Burhan browser compiler and its original JavaScript ABI adapter, relocated without modifying their bytes. It is used exclusively by differential regression tests. It is excluded from the modular service worker, generated standalone editor, and Nasij runtime requirements. It is not a supported compiler backend in the new editor.

The compiler is pinned by `UPSTREAM` and `SHA256SUMS`. Keeping a reference implementation is deliberate: changing the production engine must not silently redefine expected results.
