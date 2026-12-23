"use client";

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export interface DropdownItem { id: string | number; label: string; icon?: React.ReactNode; clear?: boolean; status?: string; separator?: boolean }
export interface BasicDropdownProps { label: string; items: DropdownItem[]; onChange?: (item: DropdownItem) => void; className?: string }
export interface DropdownListProps {
  open: boolean; items: DropdownItem[]; selectedId?: string | number; activeId?: string | number;
  onChange: (item: DropdownItem) => void; emptyMessage?: string; placement?: 'above' | 'below';
  optionPrefix?: string;
  actions?: boolean;
  /** Lista de marcar: as opções marcadas, cada uma com a sua caixa. */
  selectedIds?: (string | number)[];
}

/** Shared animated surface for standalone controls and the report's editable comboboxes. */
export function DropdownList({ open, items, selectedId, activeId, onChange, emptyMessage = 'Nenhuma opção encontrada', placement = 'below', optionPrefix = 'cell-option', actions = false, selectedIds }: DropdownListProps) {
  const reduced = useReducedMotion();
  return <AnimatePresence>{open && <motion.div
    className="dropdown-motion-surface" style={{ transformOrigin: placement === 'above' ? 'bottom' : 'top' }}
    initial={{ opacity: 0, y: reduced ? 0 : placement === 'above' ? 10 : -10, scaleY: reduced ? 1 : .95 }}
    animate={{ opacity: 1, y: 0, scaleY: 1 }}
    exit={{ opacity: 0, y: reduced ? 0 : placement === 'above' ? 8 : -8, scaleY: reduced ? 1 : .95, transition: { duration: reduced ? 0 : .15 } }}
    transition={{ type: 'spring', bounce: .15, duration: reduced ? 0 : .3 }}>
    <ul className="dropdown-items" role="presentation">{items.map((item, index) => {
      const selected = selectedIds ? selectedIds.includes(item.id) : selectedId === item.id && !item.clear;
      return <motion.li key={item.id} role="presentation" className={item.separator ? 'has-separator' : undefined}
        initial={{ opacity: reduced ? 1 : 0, x: reduced ? 0 : -6 }} animate={{ opacity: 1, x: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 26 }}>
        <button id={`${optionPrefix}-${index}`} type="button" role={actions ? 'menuitem' : 'option'} tabIndex={-1}
          aria-selected={actions ? undefined : selected} data-status={item.status}
          className={`cell-option${item.clear ? ' clear-option' : ''}${activeId === item.id ? ' is-active' : ''}`}
          onPointerDown={event => event.preventDefault()} onClick={() => onChange(item)}>
          {item.status && <span className="dropdown-status-dot" aria-hidden="true"/>}
          {selectedIds && <span className="dropdown-box" aria-hidden="true">{selected && <Check strokeWidth={3}/>}</span>}
          {item.icon && <span className="dropdown-item-icon" aria-hidden="true">{item.icon}</span>}
          <span className="dropdown-option-label">{item.label}</span>
          {selected && !selectedIds && <motion.span className="dropdown-check" aria-hidden="true" initial={{ scale: reduced ? 1 : 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}><Check size={15} strokeWidth={1.8}/></motion.span>}
        </button>
      </motion.li>;
    })}</ul>
    {!items.length && <div className="options-empty" role="status">{emptyMessage}</div>}
  </motion.div>}</AnimatePresence>;
}

export default function BasicDropdown({ label, items, onChange, className = '' }: BasicDropdownProps) {
  const [open, setOpen] = useState(false), [selected, setSelected] = useState<DropdownItem | null>(null), [active, setActive] = useState(-1);
  const ref = useRef<HTMLDivElement>(null), id = useId(), reduced = useReducedMotion();
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  const select = (item: DropdownItem) => { setSelected(item); setOpen(false); onChange?.(item); };
  return <div ref={ref} className={`basic-dropdown ${className}`}>
    <button id={`${id}-trigger`} type="button" className="basic-dropdown-trigger" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-options`} aria-activedescendant={open && active >= 0 ? `${id}-option-${active}` : undefined}
      onClick={() => setOpen(!open)} onKeyDown={event => {
        if (event.key === 'Escape' || event.key === 'Tab') { setOpen(false); return; }
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
          event.preventDefault(); setOpen(true);
          setActive(previous => !items.length ? -1 : previous < 0 ? (event.key === 'ArrowDown' ? 0 : items.length - 1) : (previous + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        }
        if (open && ['Home', 'End'].includes(event.key)) { event.preventDefault(); setActive(event.key === 'Home' ? 0 : items.length - 1); }
        if (['Enter', ' '].includes(event.key) && open && items[active]) { event.preventDefault(); select(items[active]); }
      }}><span>{selected?.label || label}</span><motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduced ? 0 : .2 }}><ChevronDown size={16}/></motion.span></button>
    <div id={`${id}-options`} className="basic-dropdown-popup" role="listbox" aria-labelledby={`${id}-trigger`} aria-hidden={!open}>
      <DropdownList open={open} items={items} selectedId={selected?.id} activeId={items[active]?.id} onChange={select} optionPrefix={`${id}-option`}/>
    </div>
  </div>;
}
