import { z } from 'zod';

const playCommandSchema = z.object({
  id: z.string().min(1).optional(),
  label: z.string().min(1).max(80),
  command: z.string().min(1).max(500),
  cwd: z.string().max(260).optional(),
  autoOpenUrl: z.boolean().optional(),
  env: z.record(z.string().max(1000)).optional()
});

const secondaryActionSchema = z.object({
  id: z.string().min(1).optional(),
  label: z.string().min(1).max(80),
  kind: z.enum(['command', 'executable', 'url']),
  target: z.string().min(1).max(500),
  cwd: z.string().max(260).optional(),
  args: z.array(z.string()).optional()
});

const sessionNoteObjectSchema = z.object({
  title: z.string().min(1).max(160),
  content: z.string().max(50_000),
  chatUrl: z.string().url().optional()
});

export const launchdeckManifestSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    description: z.string().max(4000).optional(),
    status: z.enum(['idea', 'prototype', 'wip', 'shipped', 'archived']).optional(),
    url: z.string().url().max(500).optional(),
    thumbnail: z.string().min(1).max(1000).optional(),
    hero: z.string().min(1).max(1000).optional(),
    accentColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Expected 6-digit hex color')
      .optional(),
    aiTools: z.array(z.string().min(1).max(60)).max(20).optional(),
    techStack: z.array(z.string().min(1).max(60)).max(30).optional(),
    playCommands: z.array(playCommandSchema).max(10).optional(),
    secondaryActions: z.array(secondaryActionSchema).max(20).optional(),
    sessionNote: z.union([z.string().min(1).max(50_000), sessionNoteObjectSchema]).optional()
  })
  .strict();

export type LaunchdeckManifest = z.infer<typeof launchdeckManifestSchema>;
