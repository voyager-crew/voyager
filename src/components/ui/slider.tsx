import * as React from 'react';

import { cn } from '../../lib/utils';

export interface SliderProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  onValueChange?: (value: number) => void;
  onValueCommit?: (value: number) => void;
}

const Slider = React.forwardRef<HTMLInputElement, SliderProps>(
  (
    {
      className,
      onValueChange,
      onValueCommit,
      onPointerDown,
      onMouseUp,
      onTouchEnd,
      onBlur,
      onKeyUp,
      ...props
    },
    ref,
  ) => {
    const innerRef = React.useRef<HTMLInputElement | null>(null);
    const lastValueRef = React.useRef<number | null>(
      props.value !== undefined ? Number(props.value) : null,
    );
    const dirtyRef = React.useRef(false);
    const cleanupDragRef = React.useRef<(() => void) | null>(null);

    React.useEffect(() => {
      if (props.value !== undefined) {
        lastValueRef.current = Number(props.value);
      }
    }, [props.value]);

    React.useEffect(() => () => cleanupDragRef.current?.(), []);

    const setRefs = React.useCallback(
      (node: HTMLInputElement | null) => {
        innerRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      },
      [ref],
    );

    const handleInput = (
      e: React.ChangeEvent<HTMLInputElement> | React.FormEvent<HTMLInputElement>,
    ) => {
      const value = Number((e.target as HTMLInputElement).value);
      // React fires both onInput and onChange for range inputs; skip duplicate notifications.
      if (lastValueRef.current === value) return;
      lastValueRef.current = value;
      dirtyRef.current = true;
      onValueChange?.(value);
    };

    const commitValue = (value: number) => {
      cleanupDragRef.current?.();
      cleanupDragRef.current = null;
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      onValueCommit?.(value);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLInputElement>) => {
      onPointerDown?.(e);
      cleanupDragRef.current?.();
      const finish = () => {
        const el = innerRef.current;
        if (el && dirtyRef.current) {
          commitValue(Number(el.value));
        } else {
          cleanupDragRef.current?.();
          cleanupDragRef.current = null;
        }
      };
      window.addEventListener('pointerup', finish, { once: true });
      window.addEventListener('pointercancel', finish, { once: true });
      cleanupDragRef.current = () => {
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
      };
    };

    const handleMouseUp = (e: React.MouseEvent<HTMLInputElement>) => {
      onMouseUp?.(e);
      commitValue(Number((e.target as HTMLInputElement).value));
    };

    const handleTouchEnd = (e: React.TouchEvent<HTMLInputElement>) => {
      onTouchEnd?.(e);
      commitValue(Number((e.target as HTMLInputElement).value));
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      onBlur?.(e);
      if (dirtyRef.current) {
        commitValue(Number(e.target.value));
      }
    };

    const handleKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyUp?.(e);
      if (
        ![
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'Home',
          'End',
          'PageUp',
          'PageDown',
        ].includes(e.key)
      ) {
        return;
      }
      commitValue(Number((e.target as HTMLInputElement).value));
    };

    return (
      <input
        ref={setRefs}
        type="range"
        className={cn(
          'bg-foreground/15 h-1.5 w-full cursor-pointer appearance-none rounded-full focus-visible:outline-none disabled:cursor-not-allowed',
          '[&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-card [&::-webkit-slider-thumb]:shadow-[0_1px_2px_oklch(0_0_0/0.3)] focus-visible:[&::-webkit-slider-thumb]:ring-ring/50 focus-visible:[&::-webkit-slider-thumb]:ring-2',
          '[&::-moz-range-thumb]:bg-primary [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-card [&::-moz-range-thumb]:shadow-[0_1px_2px_oklch(0_0_0/0.3)] focus-visible:[&::-moz-range-thumb]:ring-ring/50 focus-visible:[&::-moz-range-thumb]:ring-2',
          className,
        )}
        onInput={handleInput}
        onChange={handleInput}
        onPointerDown={handlePointerDown}
        onMouseUp={handleMouseUp}
        onTouchEnd={handleTouchEnd}
        onBlur={handleBlur}
        onKeyUp={handleKeyUp}
        {...props}
      />
    );
  },
);
Slider.displayName = 'Slider';

export { Slider };
