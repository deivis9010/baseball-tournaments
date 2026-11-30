import type { MessageTree } from './types';

/**
 * Adds the app's own top-level groups to the core messages. The merge is shallow, so an app
 * group with the name of a core group would replace it: such a group is typed as `never` and
 * fails typecheck ("Type '...' is not assignable to type 'never'").
 */
export function mergeMessages<C extends MessageTree, A extends MessageTree>(
  core: C,
  app: A & Readonly<Record<keyof A & keyof C, never>>,
): C & A {
  return { ...core, ...app };
}
