import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { DropdownList, type DropdownListProps } from '@/components/ui/accordion-2';

const roots = new WeakMap<HTMLElement, Root>();
const states = new WeakMap<HTMLElement, DropdownListProps>();
function render(target: HTMLElement, state: DropdownListProps) {
  let root = roots.get(target);
  if (!root) { root = createRoot(target); roots.set(target, root); }
  states.set(target, state);
  flushSync(() => root.render(<DropdownList {...state}/>));
}
Object.assign(window, { AppDropdowns: {
  render,
  close(target: HTMLElement) { const state = states.get(target); if (state) render(target, { ...state, open: false }); },
} });
