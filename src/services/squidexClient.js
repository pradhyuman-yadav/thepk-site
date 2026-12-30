/**
 * Where the Squidex CMS lives. Shared by the content transforms; asset URLs are built from it.
 * There is no credential here on purpose: anything in src/ is shipped to every visitor.
 * The CMS client itself is server/squidex.js.
 */

export const SQUIDEX_APP_NAME = 'platform';
export const SQUIDEX_URL = globalThis.process?.env?.SQUIDEX_URL || 'https://squidex.thepk.in';
