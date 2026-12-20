import { z } from 'zod';
import { transact } from '../db/index.js';
import { createNodeIn } from './documents.js';
import { json, validateContent } from './common.js';
import { withoutMarkdownSource } from '../../../../packages/editor/project.js';
export const importInput = z.object({ clientImportId: z.string().uuid(), targetFolderId: z.string().uuid().nullable(), title: z.string().max(500), content: z.unknown(), schemaVersion: z.literal(1), sourceName: z.string().max(500), sourceFormat: z.enum(['md','txt','docx']), converterVersion: z.string(), warnings: z.array(z.string().max(2000)).max(500) }).strict();
export async function importDocument(ownerId: string, raw: unknown) {
  const input = importInput.parse(raw); const content = withoutMarkdownSource(validateContent(input.content, true));
  return transact(ownerId, async tx => {
    const prior = await tx.importReceipt.findUnique({ where: { ownerId_clientImportId: { ownerId, clientImportId: input.clientImportId } } }); if (prior) return prior;
    let title = input.title.trim()||'未命名文档'; let suffix = 1;
    while (await tx.node.findFirst({ where: { ownerId, parentId: input.targetFolderId, title, deletedAt: null } })) { const suffixText=`（${++suffix}）`; title = `${title.slice(0,500-suffixText.length)}${suffixText}`; }
    const node = await createNodeIn(tx, ownerId, { kind: 'document', parentId: input.targetFolderId, title });
    await tx.document.update({ where: { nodeId: node.id }, data: { content: json(content), importMetadata: json({ sourceName: input.sourceName, sourceFormat: input.sourceFormat, converterVersion: input.converterVersion, warnings: input.warnings, importedAt: new Date().toISOString() }) } });
    return tx.importReceipt.create({ data: { ownerId, clientImportId: input.clientImportId, documentId: node.id } });
  });
}
