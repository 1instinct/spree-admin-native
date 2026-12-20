import type { BlockDocument, BlockType } from '@instincts/spree-domain';
import { router } from 'expo-router';

/**
 * The block editor is a full-screen route, so the form hands it the document and a change
 * callback by request id instead of props (like the reference picker). Every edit goes straight
 * back to the form's draft; the form's Save sends it.
 */
export interface BlockEditorSession {
  label: string;
  doc: BlockDocument;
  types: readonly BlockType[];
  onChange: (doc: BlockDocument) => void;
}

const sessions = new Map<string, BlockEditorSession>();
let next = 0;

export function openBlockEditor(session: BlockEditorSession): string {
  next += 1;
  const request = `blocks-${next}`;
  sessions.set(request, session);
  router.push({ pathname: '/more/admin/blocks', params: { request } });
  return request;
}

/** The session the editor screen was opened with, or undefined when its form is gone. */
export function blockEditorSession(request: string | undefined): BlockEditorSession | undefined {
  return request ? sessions.get(request) : undefined;
}

/** Tells the form about an edit; false when the form that asked is gone. */
export function sendBlocks(request: string, doc: BlockDocument): boolean {
  const session = sessions.get(request);
  if (!session) return false;
  session.doc = doc;
  session.onChange(doc);
  return true;
}

export function forgetBlockEditor(request: string): void {
  sessions.delete(request);
}
