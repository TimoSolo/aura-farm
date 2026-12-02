// Test helper: the recorded runs that test the Kotlin code, read in place from android/ so both suites test the same
// data (web/SPEC.md §4). Not part of core; only the tests import it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const RESOURCES = resolve(import.meta.dirname, '../../android/core/src/test/resources');

export function fixture(name: string): string {
  return readFileSync(resolve(RESOURCES, name), 'utf8');
}
