import type { SVGProps } from 'react';
import { cn } from '@/lib/utils';

type IconProps = SVGProps<SVGSVGElement>;

export function OnTrackIcon({ className, ...props }: IconProps) {
   return (
      <svg
         width="14"
         height="14"
         viewBox="0 0 14 14"
         fill="none"
         aria-hidden="true"
         className={cn('size-3.5 shrink-0', className)}
         {...props}
      >
         <circle cx="7" cy="7" r="6" fill="#22c55e" />
         <path
            d="M4.5 7.2L6.2 8.9L9.6 5.2"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
         />
      </svg>
   );
}

export function AtRiskIcon({ className, ...props }: IconProps) {
   return (
      <svg
         width="14"
         height="14"
         viewBox="0 0 14 14"
         fill="none"
         aria-hidden="true"
         className={cn('size-3.5 shrink-0', className)}
         {...props}
      >
         <circle cx="7" cy="7" r="6" fill="#f59e0b" />
         <path d="M7 4.1V7.6" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
         <circle cx="7" cy="9.9" r="0.85" fill="#ffffff" />
      </svg>
   );
}

export function OffTrackIcon({ className, ...props }: IconProps) {
   return (
      <svg
         width="14"
         height="14"
         viewBox="0 0 14 14"
         fill="none"
         aria-hidden="true"
         className={cn('size-3.5 shrink-0', className)}
         {...props}
      >
         <circle cx="7" cy="7" r="6" fill="#ef4444" />
         <path d="M5 5L9 9M9 5L5 9" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
   );
}

export function NoUpdateIcon({ className, ...props }: IconProps) {
   return (
      <svg
         width="14"
         height="14"
         viewBox="0 0 14 14"
         fill="none"
         aria-hidden="true"
         className={cn('size-3.5 shrink-0', className)}
         {...props}
      >
         <circle
            cx="7"
            cy="7"
            r="5.5"
            stroke="#8a8f98"
            strokeWidth="1.4"
            strokeDasharray="1.8 2.1"
            strokeLinecap="round"
         />
      </svg>
   );
}

export const projectHealthIconMap = {
   'on-track': OnTrackIcon,
   'at-risk': AtRiskIcon,
   'off-track': OffTrackIcon,
   'no-update': NoUpdateIcon,
} as const;

export function ProjectHealthIcon({ health, className }: { health: string; className?: string }) {
   const Icon = projectHealthIconMap[health as keyof typeof projectHealthIconMap] ?? NoUpdateIcon;
   return <Icon className={className} />;
}
