/**
 * Lightweight, adblock-safe Poki SDK v2 wrapper.
 * Works identically in browsers (with or without PokiSDK loaded) and Node.js.
 */
export class PokiAdapter {
  constructor(options = {}) {
    const {
      sdk = undefined,
      onAdMuteChange = null,
      onAdStateChange = null,
    } = options;

    this._sdk = sdk !== undefined ? sdk : (globalThis?.PokiSDK ?? null);
    this._onAdMuteChange = typeof onAdMuteChange === 'function' ? onAdMuteChange : null;
    this._onAdStateChange = typeof onAdStateChange === 'function' ? onAdStateChange : null;

    this._initialized = false;
    this._initPromise = null;
    this._loadingFinished = false;
    this._gameplayActive = false;
    this._inAdBreak = false;
    this._hasStartedOnce = false;
    this._skipNextCommercial = false;
  }

  isAvailable() {
    return Boolean(this._sdk && typeof this._sdk.init === 'function');
  }

  isInAdBreak() {
    return this._inAdBreak;
  }

  isGameplayActive() {
    return this._gameplayActive;
  }

  init() {
    if (this._initialized) return Promise.resolve(true);
    if (this._initPromise) return this._initPromise;
    if (!this.isAvailable()) return Promise.resolve(false);

    this._initPromise = (async () => {
      try {
        await this._sdk.init();
        this._initialized = true;
        return true;
      } catch {
        // Adblock or SDK init failure — continue smoothly without ads.
        return false;
      } finally {
        this._initPromise = null;
      }
    })();

    return this._initPromise;
  }

  gameLoadingFinished() {
    if (this._loadingFinished) return false;
    this._loadingFinished = true;
    try {
      if (this._sdk && typeof this._sdk.gameLoadingFinished === 'function') {
        this._sdk.gameLoadingFinished();
        return true;
      }
    } catch {
      // Safe no-op
    }
    return false;
  }

  gameplayStart() {
    if (this._inAdBreak || this._gameplayActive) return false;
    this._gameplayActive = true;
    this._hasStartedOnce = true;
    try {
      if (this._sdk && typeof this._sdk.gameplayStart === 'function') {
        this._sdk.gameplayStart();
      }
    } catch {
      // Safe no-op
    }
    return true;
  }

  gameplayStop() {
    if (!this._gameplayActive) return false;
    this._gameplayActive = false;
    try {
      if (this._sdk && typeof this._sdk.gameplayStop === 'function') {
        this._sdk.gameplayStop();
      }
    } catch {
      // Safe no-op
    }
    return true;
  }

  async commercialBreak({ onStart = null, onEnd = null, force = false } = {}) {
    if (this._inAdBreak) return false;
    if (!force && !this._hasStartedOnce) return false;
    if (!force && this._skipNextCommercial) {
      this._skipNextCommercial = false;
      return false;
    }

    const wasActive = this._gameplayActive;
    if (wasActive) {
      this.gameplayStop();
    }

    if (!this._sdk || typeof this._sdk.commercialBreak !== 'function') {
      return false;
    }

    this._inAdBreak = true;
    this._notifyMute(true);
    this._notifyState(true);
    if (typeof onStart === 'function') onStart();

    try {
      await this._sdk.commercialBreak();
      return true;
    } catch {
      return false;
    } finally {
      this._inAdBreak = false;
      this._notifyMute(false);
      this._notifyState(false);
      if (typeof onEnd === 'function') onEnd();
    }
  }

  async rewardedBreak({ onStart = null, onEnd = null } = {}) {
    if (this._inAdBreak) return false;

    const wasActive = this._gameplayActive;
    if (wasActive) {
      this.gameplayStop();
    }

    if (!this._sdk || typeof this._sdk.rewardedBreak !== 'function') {
      return false;
    }

    this._inAdBreak = true;
    this._notifyMute(true);
    this._notifyState(true);
    if (typeof onStart === 'function') onStart();

    try {
      const granted = await this._sdk.rewardedBreak();
      if (granted === true) {
        this._skipNextCommercial = true;
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      this._inAdBreak = false;
      this._notifyMute(false);
      this._notifyState(false);
      if (typeof onEnd === 'function') onEnd();
    }
  }

  openExternalLink(url) {
    if (!url || !this._sdk || typeof this._sdk.openExternalLink !== 'function') {
      return false;
    }
    try {
      this._sdk.openExternalLink(url);
      return true;
    } catch {
      return false;
    }
  }

  _notifyMute(muted) {
    if (!this._onAdMuteChange) return;
    try {
      this._onAdMuteChange(Boolean(muted));
    } catch {
      // Never break ad cleanup
    }
  }

  _notifyState(inAd) {
    if (!this._onAdStateChange) return;
    try {
      this._onAdStateChange(Boolean(inAd));
    } catch {
      // Never break ad cleanup
    }
  }
}
