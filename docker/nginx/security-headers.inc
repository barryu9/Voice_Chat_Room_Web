# The API and media host may be separate from the page. Script and worklet
# code is served from this origin. Only RNNoise needs WebAssembly compilation.
add_header Content-Security-Policy "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "same-origin" always;
add_header Permissions-Policy "microphone=(self), camera=(), geolocation=()" always;
