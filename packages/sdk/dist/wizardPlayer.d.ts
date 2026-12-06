import type { StsWizard, StsWizardStep } from './types.js';
export type WizardPlayerEvents = {
    onStep?: (step: StsWizardStep, index: number) => void;
    onSpeakingChange?: (speaking: boolean) => void;
    /** How much of the current line has been said, 0 to 1 (about 12 times a second), for typed captions. */
    onProgress?: (fraction: number) => void;
    /** `start()` only: the tour reached its last step. A followed tour keeps listening until `stop()`. */
    onEnd?: () => void;
};
/**
 * Plays a tour on the creator's own page, marking the active `[data-sts-step]` section with
 * `data-sts-active` (style it however you like). Two ways to run it:
 * - `start()`: the tour leads. It scrolls to each section in turn and narrates it.
 * - `follow()`: the visitor leads. Nothing scrolls; a section speaks when the visitor scrolls it
 *   into the middle of the screen. Scrolling back to it after moving on plays its "welcome back"
 *   line (`returnNarration`) instead, when it has one. A step with no target plays at the start.
 * Steps whose target is missing on this page are skipped, so one tour can cover many pages.
 */
export declare function createWizardPlayer(wizard: StsWizard, events?: WizardPlayerEvents): {
    readonly steps: StsWizardStep[];
    /** The tour leads. Call from a click handler (browsers block audio without a user gesture). */
    start(index?: number): void;
    /**
     * The visitor leads. Call from a click handler the first time so sound is allowed. Call it
     * again after your site changes page without a reload, to pick up that page's sections.
     */
    follow(): void;
    /**
     * Plays one step from your own code, by its id or its `data-sts-step` name, for example from
     * `window.addEventListener('my-event', () => tour.play('pricing'))`. Browsers only allow sound
     * after the visitor clicked once on the page, so start or follow the tour from a click first
     * (or call `unlock()` from any click). Returns false when there is no such step.
     */
    play(step: string): boolean;
    /** Call from any click to allow sound for steps you play later with `play()`. */
    unlock(): void;
    /** Lets every step play again, for example when the visitor restarts the tour. */
    reset(): void;
    stop(): void;
    setMuted(value: boolean): void;
};
export type WizardPlayer = ReturnType<typeof createWizardPlayer>;
