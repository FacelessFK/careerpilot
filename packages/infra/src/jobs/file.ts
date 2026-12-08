import { readFileSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { CareerPilotError } from '@careerpilot/core';
import { extractResumeFile } from '../documents/import.js';
import { extractJobPage } from './html.js';

export interface JobFileText {
  fileName: string;
  text: string;
  title: string | null;
  company: string | null;
  warnings: string[];
}

const HTML_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Reads a saved job description: .txt, .md, .docx or text .pdf (with the resume importer's
 * limits and type checks), or a saved .html page (text only; nothing in it is run or fetched).
 */
export async function readJobFile(path: string): Promise<JobFileText> {
  const ext = extname(path).toLowerCase();
  if (ext === '.html' || ext === '.htm') {
    const size = statSync(path).size;
    if (size > HTML_MAX_BYTES) {
      throw new CareerPilotError('VALIDATION', 'The HTML file is larger than 5 MB.');
    }
    const page = extractJobPage(readFileSync(path, 'utf8'));
    return {
      fileName: basename(path),
      text: page.text,
      title: page.title,
      company: page.company,
      warnings: [],
    };
  }
  const extracted = await extractResumeFile(path);
  if (extracted.quality === 'unreadable') {
    throw new CareerPilotError(
      'VALIDATION',
      'No text could be extracted from this file. Paste the job text with --text instead.',
    );
  }
  return {
    fileName: extracted.fileName,
    text: extracted.text,
    title: null,
    company: null,
    warnings: extracted.warnings.filter((w) => !/resume/i.test(w)),
  };
}
