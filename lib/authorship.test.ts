import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelName } from './authorship';

test('model ids read as the names people use', () => {
   const names = {
      'claude-opus-5-6': 'Opus 5.6',
      'claude-haiku-4-5-20251001': 'Haiku 4.5',
      'claude-3-5-sonnet-20241022': 'Sonnet 3.5',
      'anthropic/claude-fable-5-2[1m]': 'Fable 5.2',
      'gpt-6.3-astra': 'GPT-6.3 Astra',
      'gpt-5': 'GPT-5',
      'gemini-4-neon': 'Gemini 4 Neon',
      'google/gemini-4-5-flash': 'Gemini 4.5 Flash',
      'kimi-k3': 'Kimi K3',
   };
   for (const [id, name] of Object.entries(names)) assert.equal(modelName(id), name);
});
