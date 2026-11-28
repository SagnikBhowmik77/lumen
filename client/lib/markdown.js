'use client';
// Markdown for replies, sanitised before showing so a reply (or a shared chat) can never run code.
import { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

export const markdownToHtml = (text) => DOMPurify.sanitize(marked.parse(text ?? '', { breaks: true }));

export function Markdown({ text, className = '' }) {
  const html = useMemo(() => markdownToHtml(text), [text]);
  return <div className={`md ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
