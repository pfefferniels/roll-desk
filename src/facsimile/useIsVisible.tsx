import { RefObject, useEffect, useState } from "react";

/**
 * Whether the element is in view, or within `reach` of it: a margin
 * around the viewport as CSS writes one, so that what is about to
 * scroll into view can be fetched before it does.
 */
export default function useIsVisible(ref: RefObject<Element | null>, reach = '0px'): boolean {
    const [isIntersecting, setIntersecting] = useState(false);

    useEffect(() => {
        if (!ref.current) return 

        // Create an IntersectionObserver to observe the ref's visibility
        const observer = new IntersectionObserver(([entry]) => {
            if (entry) setIntersecting(entry.isIntersecting)
        }, { rootMargin: reach });

        // Start observing the element
        observer.observe(ref.current);

        // Cleanup the observer when the component unmounts or ref changes
        return () => {
            observer.disconnect();
        };
    }, [ref, reach]);

    return isIntersecting;
}
