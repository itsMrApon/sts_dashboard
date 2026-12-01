"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowRight } from "lucide-react";

import Link from "next/link";

import { cn } from "@/lib/utils";

type MenuItem = {
  label: string;
  href: string;
  /** Small, still text after the label, such as a "Connected" status. */
  meta?: ReactNode;
};

interface MenuVerticalProps {
  menuItems: MenuItem[];
  color?: string;
  skew?: number;
  className?: string;
  /** Label size and weight; defaults to the large "font-semibold text-4xl". */
  labelClassName?: string;
}

const MotionLink = motion.create(Link);

export const MenuVertical = ({
  menuItems = [],
  color = "#ff6900",
  skew = 0,
  className,
  labelClassName = "font-semibold text-4xl",
}: MenuVerticalProps) => {
  return (
    <div className={cn("flex w-fit flex-col gap-4 px-10", className)}>
      {menuItems.map((item, index) => (
        <motion.div
          key={`${item.href}-${index}`}
          className="group/nav flex items-center gap-2 cursor-pointer text-zinc-900 dark:text-zinc-50"
          initial="initial"
          whileHover="hover"
        >
          <motion.div
            variants={{
              initial: { x: "-100%", color: "inherit", opacity: 0 },
              hover: { x: 0, color, opacity: 1 },
            }}
            transition={{ duration: 0.3, ease: "easeOut" }}
            className="z-0"
          >
            <ArrowRight strokeWidth={3} className="size-10" />
          </motion.div>

          <MotionLink
            href={item.href}
            variants={{
              initial: { x: -40, color: "inherit" },
              hover: { x: 0, color, skewX: skew },
            }}
            transition={{ duration: 0.3, ease: "easeOut" }}
            className={cn("no-underline", labelClassName)}
          >
            {item.label}
          </MotionLink>

          {item.meta ? (
            <motion.span
              variants={{ initial: { x: -40 }, hover: { x: 0 } }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              className="ml-1 shrink-0"
            >
              {item.meta}
            </motion.span>
          ) : null}
        </motion.div>
      ))}
    </div>
  );
};
