'use client';

import { useEffect, useRef } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useCreateIssueStore } from '@/store/create-issue-store';
import { useSearchStore } from '@/store/search-store';
import { useShortcutsHelpStore } from '@/store/shortcuts-help-store';
import { hasOpenKeyboardBlockingLayer, isEditableTarget } from './keyboard-utils';

const goToRoutes = {
   h: '/home',
   i: '/issues',
   m: '/my-work',
   p: '/projects',
   d: '/docs',
   u: '/pulse',
   e: '/experiments',
   s: '/settings',
} as const;

type GoToKey = keyof typeof goToRoutes;

const sequenceTimeoutMs = 800;

export function GlobalShortcuts() {
   const navigate = useNavigate();
   const location = useRouterState({ select: (state) => state.location });
   const { openModal } = useCreateIssueStore();
   const { openSearch } = useSearchStore();
   const { open } = useShortcutsHelpStore();
   const goPressedAtRef = useRef(0);

   useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
         const pathname = location.pathname;
         const search = location.search as { tab?: string };
         const isIssuesRoute = pathname === '/issues' || pathname.startsWith('/issues/');
         const isProjectIssuesRoute = pathname.startsWith('/projects/') && search.tab === 'issues';

         if (isEditableTarget(event.target) || hasOpenKeyboardBlockingLayer()) {
            goPressedAtRef.current = 0;
            return;
         }

         if (
            event.key === '?' &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.repeat
         ) {
            goPressedAtRef.current = 0;
            event.preventDefault();
            open();
            return;
         }

         if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat) {
            goPressedAtRef.current = 0;
            return;
         }

         const normalizedKey = event.key.toLowerCase();
         const awaitingGoKey =
            goPressedAtRef.current > 0 && Date.now() - goPressedAtRef.current <= sequenceTimeoutMs;

         if (awaitingGoKey) {
            goPressedAtRef.current = 0;
            if (normalizedKey in goToRoutes) {
               event.preventDefault();
               event.stopPropagation();
               void navigate({ to: goToRoutes[normalizedKey as GoToKey] });
               return;
            }
            if (event.key === 'Escape') {
               event.preventDefault();
               return;
            }
         }

         if (normalizedKey === 'g') {
            goPressedAtRef.current = Date.now();
            return;
         }

         goPressedAtRef.current = 0;

         if (normalizedKey === 'c' || event.code === 'KeyC') {
            event.preventDefault();
            openModal();
            return;
         }

         if (event.key === '/' && (isIssuesRoute || isProjectIssuesRoute)) {
            event.preventDefault();
            openSearch();
         }
      };

      // Capture phase so `g` + `s`/`p` navigation sequences preempt issue-level `s`/`p` shortcuts.
      window.addEventListener('keydown', handleKeyDown, true);
      return () => {
         goPressedAtRef.current = 0;
         window.removeEventListener('keydown', handleKeyDown, true);
      };
   }, [location, navigate, open, openModal, openSearch]);

   return null;
}
