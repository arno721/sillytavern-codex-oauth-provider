# Test shims

`util.js` and `users.js` are minimal test-only shims so the provider's integration tests can run in this standalone source repository. They are **not** part of the installer payload and are never copied into a SillyTavern installation. At runtime, the plugin imports the corresponding APIs from the target SillyTavern checkout.
