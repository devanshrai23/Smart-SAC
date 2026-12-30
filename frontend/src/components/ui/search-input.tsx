import type { ComponentProps } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A search box with its glass. Name it with `aria-label`; `className` sizes the box. */
export const SearchInput = ({ className, ...props }: Omit<ComponentProps<typeof Input>, "type">) => (
  <div className={cn("relative", className)}>
    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
    <Input type="search" className="pl-9 text-foreground" {...props} />
  </div>
);
