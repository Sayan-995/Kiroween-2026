import type { DomainEvent } from '@game2/contracts';

/** Receives rule events after a tick without access to match state. */
export interface PresentationObserver {
  onEvent(event: DomainEvent): void;
}

export interface PresentationRegistry {
  present(events: readonly DomainEvent[]): void;
}

export function createPresentationRegistry(observers: readonly PresentationObserver[]): PresentationRegistry {
  return {
    present(events: readonly DomainEvent[]): void {
      for (const event of events) {
        for (const observer of observers) observer.onEvent(event);
      }
    },
  };
}
