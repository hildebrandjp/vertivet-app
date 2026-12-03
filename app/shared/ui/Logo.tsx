import Image from "next/image";
import { cx } from "../utils/cx";
import styles from "./Logo.module.css";

export interface LogoProps {
  size?: "sm" | "md" | "lg";
  /** Use a light backing to keep the navy artwork legible on dark surfaces. */
  inverse?: boolean;
  className?: string;
}

export function Logo({ size = "md", inverse = false, className }: LogoProps) {
  return (
    <Image
      src="/images/logo.png"
      alt="VertiVet — Transforming pet care"
      width={207}
      height={65}
      unoptimized
      className={cx(styles.logo, className)}
      data-size={size}
      data-inverse={inverse || undefined}
    />
  );
}
