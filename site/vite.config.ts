import { defineConfig } from 'vite';

// Relative addresses, so the page works in any folder of a web server.
export default defineConfig({ base: './', server: { fs: { allow: ['..'] } } });
