import { useEffect, useState } from "react";
import { fetchAttachedFormCached } from "../utils/formAttachment";
import type { IFormAttachment } from "../utils/types";

/**
 * Resolves an attached form's name. `title` is null until it loads (or when
 * the form has none); `fallbackLabel` is a shortened naddr to show instead.
 */
export function useAttachedFormTitle({ naddr, viewKey }: IFormAttachment) {
  const [title, setTitle] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    setTitle(null);

    const resolveTitle = async () => {
      try {
        const form = await fetchAttachedFormCached<{ name?: string }>({
          naddr,
          viewKey,
        });
        const nextTitle = form.name?.trim();

        if (!cancelled) {
          setTitle(nextTitle || null);
        }
      } catch {
        if (!cancelled) {
          setTitle(null);
        }
      }
    };

    void resolveTitle();

    return () => {
      cancelled = true;
    };
  }, [naddr, viewKey]);

  const fallbackLabel =
    naddr.length > 24 ? `${naddr.slice(0, 12)}…${naddr.slice(-8)}` : naddr;

  return { title, fallbackLabel };
}
