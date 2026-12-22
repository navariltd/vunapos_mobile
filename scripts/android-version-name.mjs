import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export function parseVersion(value) {
  if (typeof value !== 'string' || !versionPattern.test(value)) throw new Error(`Expected MAJOR.MINOR.PATCH, got ${value}`);
  const parts = value.split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('Version component is too large.');
  return parts;
}
export function nextVersion(base, messages) {
  let [major, minor, patch] = parseVersion(base);
  if (!messages.length) return base;
  if (messages.some(message => /^[a-z]+(?:\([^\n]*\))?!:/m.test(message) || /^BREAKING[ -]CHANGE:/m.test(message))) {
    major++; minor = 0; patch = 0;
  } else if (messages.some(message => /^feat(?:\([^\n]*\))?:/m.test(message))) {
    minor++; patch = 0;
  } else { patch++; }
  const result = `${major}.${minor}.${patch}`;
  parseVersion(result);
  return result;
}

/** Use reachable release tags, not app.json's historical 1.0.0 + build code.
 * Exact tags win so concurrent semantic-release tagging gives the same result
 * for ordinary feat/fix/breaking releases. No tags are created by this script. */
export function androidVersionName(cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const tags = git('tag', '--merged', 'HEAD', '--sort=-version:refname').split('\n')
    .filter(tag => /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag));
  const exact = new Set(git('tag', '--points-at', 'HEAD').split('\n'));
  const tagged = tags.find(tag => exact.has(tag));
  if (tagged) return tagged.slice(1);
  if (!tags.length) {
    const base = JSON.parse(readFileSync(`${cwd}/app.json`, 'utf8')).expo.version;
    parseVersion(base);
    return base;
  }
  const baseTag = tags[0];
  const messages = git('log', '--format=%B%x00', `${baseTag}..HEAD`).split('\0').map(s => s.trim()).filter(Boolean);
  return nextVersion(baseTag.slice(1), messages);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(androidVersionName());
}
