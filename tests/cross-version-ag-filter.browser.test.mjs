/** Federal AG release entrypoint: real Type popup, not the whole business regression. */
process.argv.push('--cross-filter');
await import('./translation-workspace.browser.test.mjs');
