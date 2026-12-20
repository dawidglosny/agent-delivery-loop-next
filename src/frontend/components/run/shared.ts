// Agent run UI: the resolver envelope and ids shared by the run and review forms.
import React from 'react';

export type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; field?: string } };

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

