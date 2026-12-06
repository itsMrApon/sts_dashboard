const ACTIVE_ATTR = 'data-sts-active';
const GAP_BETWEEN_STEPS_MS = 600;
/** Follow mode: a section counts as reached once it sits in the middle of the screen this long. */
const DWELL_MS = 600;
/** Follow mode: a section's "welcome back" line waits this long after it last spoke. */
const RETURN_COOLDOWN_MS = 12000;
function readingTimeMs(text) {
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    return Math.min(14000, Math.max(2500, words * 380));
}
function findTarget(step) {
    if (!step.target || typeof document === 'undefined')
        return null;
    return document.querySelector(`[data-sts-step="${CSS.escape(step.target)}"]`);
}
/**
 * Plays a tour on the creator's own page, marking the active `[data-sts-step]` section with
 * `data-sts-active` (style it however you like). Two ways to run it:
 * - `start()`: the tour leads. It scrolls to each section in turn and narrates it.
 * - `follow()`: the visitor leads. Nothing scrolls; a section speaks when the visitor scrolls it
 *   into the middle of the screen. Scrolling back to it after moving on plays its "welcome back"
 *   line (`returnNarration`) instead, when it has one. A step with no target plays at the start.
 * Steps whose target is missing on this page are skipped, so one tour can cover many pages.
 */
export function createWizardPlayer(wizard, events = {}) {
    const audio = typeof Audio === 'undefined' ? null : new Audio();
    let runId = 0;
    let muted = false;
    let cancelCurrent = null;
    let observer = null;
    let dwellTimer = null;
    const played = new Set();
    /** Follow mode: sections the visitor scrolled away from after they spoke, and when each last spoke. */
    const departed = new Set();
    const lastSaid = new Map();
    /** Follow mode: a line is being spoken; the section in the middle of the screen right now. */
    let talking = false;
    let following = false;
    let middle = null;
    let byTarget = new Map();
    let playable = wizard.steps.filter((step) => !step.target || findTarget(step));
    function clearActive() {
        document.querySelectorAll(`[${ACTIVE_ATTR}]`).forEach((el) => el.removeAttribute(ACTIVE_ATTR));
    }
    function wait(ms) {
        return new Promise((resolve) => {
            const timer = setTimeout(resolve, ms);
            cancelCurrent = () => {
                clearTimeout(timer);
                resolve();
            };
        });
    }
    function speakWithBrowser(text) {
        if (typeof speechSynthesis === 'undefined')
            return wait(readingTimeMs(text));
        const lang = wizard.language === 'bn' ? 'bn' : 'en';
        const voice = speechSynthesis.getVoices().find((item) => item.lang.toLowerCase().startsWith(lang)) ?? null;
        if (lang === 'bn' && !voice)
            return wait(readingTimeMs(text));
        return new Promise((resolve) => {
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.lang = lang === 'bn' ? 'bn-BD' : 'en-US';
            if (voice)
                utterance.voice = voice;
            const guard = setTimeout(resolve, readingTimeMs(text) + 4000);
            const done = () => {
                clearTimeout(guard);
                resolve();
            };
            utterance.onend = done;
            utterance.onerror = done;
            cancelCurrent = () => {
                speechSynthesis.cancel();
                done();
            };
            speechSynthesis.speak(utterance);
        });
    }
    let clipPlaying = false;
    /** Reports how far into the line we are: the clip's own clock, else an estimate from its length. */
    function trackProgress(text) {
        if (!events.onProgress)
            return () => undefined;
        const startedAt = Date.now();
        const estimate = readingTimeMs(text);
        events.onProgress(0);
        const timer = setInterval(() => {
            const fromClip = clipPlaying && audio && audio.duration && Number.isFinite(audio.duration) ? audio.currentTime / audio.duration : null;
            events.onProgress?.(Math.min(1, fromClip ?? (Date.now() - startedAt) / estimate));
        }, 80);
        return () => {
            clearInterval(timer);
            events.onProgress?.(1);
        };
    }
    function speakWithClip(url) {
        return new Promise((resolve) => {
            if (!audio)
                return resolve(false);
            audio.onended = () => resolve(true);
            audio.onerror = () => resolve(false);
            cancelCurrent = () => {
                audio.pause();
                resolve(true);
            };
            audio.src = url;
            audio.play().catch(() => resolve(false));
        });
    }
    async function narrate(step) {
        const done = trackProgress(step.narration);
        try {
            if (muted)
                return await wait(readingTimeMs(step.narration));
            if (step.audioUrl) {
                clipPlaying = true;
                const ok = await speakWithClip(step.audioUrl);
                clipPlaying = false;
                if (ok)
                    return;
            }
            return await speakWithBrowser(step.narration);
        }
        finally {
            clipPlaying = false;
            done();
        }
    }
    async function playFrom(index) {
        const id = ++runId;
        for (let i = index; i < playable.length; i += 1) {
            const step = playable[i];
            clearActive();
            const target = findTarget(step);
            if (target) {
                target.setAttribute(ACTIVE_ATTR, 'true');
                const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
            }
            events.onStep?.(step, i);
            events.onSpeakingChange?.(true);
            await narrate(step);
            if (id !== runId)
                return;
            events.onSpeakingChange?.(false);
            await wait(GAP_BETWEEN_STEPS_MS);
            if (id !== runId)
                return;
        }
        clearActive();
        events.onEnd?.();
    }
    function unlockAudio() {
        if (!audio)
            return;
        audio.muted = true;
        void audio.play().catch(() => undefined);
        audio.pause();
        audio.muted = false;
    }
    function silence() {
        runId += 1;
        talking = false;
        cancelCurrent?.();
        audio?.pause();
        if (typeof speechSynthesis !== 'undefined')
            speechSynthesis.cancel();
    }
    function stopFollowing() {
        following = false;
        observer?.disconnect();
        observer = null;
        if (dwellTimer)
            clearTimeout(dwellTimer);
        dwellTimer = null;
    }
    /**
     * What a section says now: its line the first time; after the visitor left it and came back, its
     * "welcome back" line (said differently, like a person noticing); otherwise nothing.
     */
    function lineFor(step) {
        if (!played.has(step.id))
            return step;
        if (!step.target || !departed.has(step.id) || !step.returnNarration)
            return null;
        if (Date.now() - (lastSaid.get(step.id) ?? 0) < RETURN_COOLDOWN_MS)
            return null;
        return { ...step, narration: step.returnNarration, audioUrl: step.returnAudioUrl ?? null };
    }
    /** Says `line` for `step`, cutting off whichever line was still talking. */
    async function say(step, line) {
        played.add(step.id);
        departed.delete(step.id);
        lastSaid.set(step.id, Date.now());
        silence();
        const id = runId;
        talking = true;
        clearActive();
        findTarget(step)?.setAttribute(ACTIVE_ATTR, 'true');
        events.onStep?.(line, playable.findIndex((item) => item.id === step.id));
        events.onSpeakingChange?.(true);
        await narrate(line);
        if (id !== runId)
            return;
        talking = false;
        events.onSpeakingChange?.(false);
        if (!following)
            return;
        // While that line played the visitor may have moved on: speak the section they are at now,
        // never one they already scrolled past.
        const here = middle ? byTarget.get(middle) : undefined;
        if (!here || !lineFor(here))
            return;
        await wait(GAP_BETWEEN_STEPS_MS);
        const next = id === runId && !talking && middle === here.target ? lineFor(here) : null;
        if (next)
            void say(here, next);
    }
    /** Follow mode: a reached section never cuts off the line being spoken (the greeting included). */
    function reached(step) {
        if (talking)
            return; // picked up when the current line ends, if the visitor is still there
        const line = lineFor(step);
        if (line)
            void say(step, line);
    }
    function follow() {
        stopFollowing();
        following = true;
        playable = wizard.steps.filter((step) => !step.target || findTarget(step));
        byTarget = new Map(playable.filter((step) => step.target).map((step) => [step.target, step]));
        middle = null;
        const opener = playable.find((step) => !step.target);
        if (opener && !played.has(opener.id))
            void say(opener, opener);
        if (typeof IntersectionObserver === 'undefined')
            return;
        observer = new IntersectionObserver((entries) => {
            const visible = entries.filter((entry) => entry.isIntersecting);
            if (visible.length === 0)
                return;
            const target = visible[visible.length - 1].target.getAttribute('data-sts-step');
            if (!target || target === middle)
                return;
            const left = middle ? byTarget.get(middle) : undefined;
            if (left)
                departed.add(left.id);
            middle = target;
            if (dwellTimer)
                clearTimeout(dwellTimer);
            dwellTimer = setTimeout(() => {
                const step = middle ? byTarget.get(middle) : undefined;
                if (step)
                    reached(step);
            }, DWELL_MS);
        }, 
        // Only the middle fifth of the screen counts, so a section is "reached", not just peeking in.
        { rootMargin: '-40% 0px -40% 0px' });
        byTarget.forEach((_step, target) => {
            const element = document.querySelector(`[data-sts-step="${CSS.escape(target)}"]`);
            if (element)
                observer?.observe(element);
        });
    }
    return {
        get steps() {
            return playable;
        },
        /** The tour leads. Call from a click handler (browsers block audio without a user gesture). */
        start(index = 0) {
            stopFollowing();
            unlockAudio();
            void playFrom(index);
        },
        /**
         * The visitor leads. Call from a click handler the first time so sound is allowed. Call it
         * again after your site changes page without a reload, to pick up that page's sections.
         */
        follow() {
            unlockAudio();
            follow();
        },
        /**
         * Plays one step from your own code, by its id or its `data-sts-step` name, for example from
         * `window.addEventListener('my-event', () => tour.play('pricing'))`. Browsers only allow sound
         * after the visitor clicked once on the page, so start or follow the tour from a click first
         * (or call `unlock()` from any click). Returns false when there is no such step.
         */
        play(step) {
            const found = wizard.steps.find((item) => item.id === step || item.target === step);
            if (!found)
                return false;
            void say(found, found);
            return true;
        },
        /** Call from any click to allow sound for steps you play later with `play()`. */
        unlock() {
            unlockAudio();
        },
        /** Lets every step play again, for example when the visitor restarts the tour. */
        reset() {
            played.clear();
            departed.clear();
            lastSaid.clear();
        },
        stop() {
            stopFollowing();
            silence();
            clearActive();
            events.onSpeakingChange?.(false);
        },
        setMuted(value) {
            muted = value;
            if (value)
                silence();
        },
    };
}
