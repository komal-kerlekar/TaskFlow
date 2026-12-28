import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from 'react'
import { Link, type LinkProps } from 'react-router-dom'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md'

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-accent-600 text-white hover:bg-accent-700',
  secondary: 'border border-line bg-surface text-ink hover:bg-surface-muted',
  ghost: 'text-ink-secondary hover:bg-surface-muted hover:text-ink',
  danger: 'bg-danger-600 text-white hover:bg-danger-700',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-9 px-4 text-sm',
}

const baseClasses =
  'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60'

/**
 * Class string for a button-shaped element — used by `<button>`,
 * react-router links, and full-page action links so every button-like
 * control shares one look. Not exported: a non-component export would
 * break Fast refresh (Milestone 4.4).
 */
function buttonClasses(variant: ButtonVariant, size: ButtonSize, className?: string): string {
  const base = `${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]}`
  return className ? `${base} ${className}` : base
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

/**
 * Standard button element. Defaults to type="button" so it never
 * accidentally submits a form.
 */
export function Button({ variant = 'primary', size = 'md', type = 'button', className, ...props }: ButtonProps) {
  return <button type={type} className={buttonClasses(variant, size, className)} {...props} />
}

interface LinkButtonProps extends Omit<LinkProps, 'className'> {
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
}

/**
 * Button that navigates (renders a real <a> under the hood), so link-style
 * actions stay semantic and support open-in-new-tab.
 */
export function LinkButton({ variant = 'primary', size = 'md', className, ...props }: LinkButtonProps) {
  return <Link className={buttonClasses(variant, size, className)} {...props} />
}

interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

/**
 * Anchor styled as a button — for REAL navigations that leave the SPA
 * (the Google OAuth start, Milestone 4.4). Semantically a link, so
 * open-in-new-tab, copy-link, and assistive tech behave correctly; a
 * react-router link cannot be used because the target is an external
 * redirect the browser must follow itself.
 */
export function ButtonLink({ variant = 'primary', size = 'md', className, ...props }: ButtonLinkProps) {
  return <a className={buttonClasses(variant, size, className)} {...props} />
}
