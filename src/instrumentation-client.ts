import { observeChunks } from './lib/chunk-monitor';

if (process.env.NODE_ENV === 'production') observeChunks();
