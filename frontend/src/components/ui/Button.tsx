import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'md' | 'sm';

const BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand hover:bg-[#1D4ED8] active:bg-brand-dark text-white',
  secondary: 'border border-border-hairline bg-white hover:bg-canvas text-ink',
  danger: 'bg-danger hover:bg-[#9F1239] text-white',
  ghost: 'text-ink-body hover:bg-[#F1F5F9] hover:text-ink',
};

const SIZES: Record<ButtonSize, string> = {
  md: 'h-9 px-3.5 text-[13px]',
  sm: 'h-8 px-3 text-[12px]',
};

/** Class string for the rare spot that needs button styling on a non-button element. */
export function buttonClasses(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  extra = ''
) {
  return `${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${extra}`.trim();
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** Shared button. Defaults to type="button" so it never submits a form by accident. */
export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className = '',
  ...rest
}: ButtonProps) {
  return <button type={type} className={buttonClasses(variant, size, className)} {...rest} />;
}
