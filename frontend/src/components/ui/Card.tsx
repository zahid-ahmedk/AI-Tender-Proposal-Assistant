import React from 'react';

interface CardProps extends React.HTMLAttributes<HTMLElement> {
  /** Element to render. Use "section" with an aria-label for landmark regions, "li" inside a list. */
  as?: 'div' | 'section' | 'article' | 'form' | 'li';
}

/** White surface with the hairline border used across the workspace. */
export function Card({ as: Tag = 'div', className = '', ...rest }: CardProps) {
  return <Tag className={`bg-white border border-[#E2E8F0] rounded-[8px] ${className}`.trim()} {...rest} />;
}
