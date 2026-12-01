import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { __resetVideoDurationsForTests, cachedVideoDuration, loadVideoDuration } from '@/utils/videoDuration';

/** Every `<video>` the queue creates, so a test can answer its metadata request. */
let videos: HTMLVideoElement[];

function answer(video: HTMLVideoElement, duration: number): void {
  Object.defineProperty(video, 'duration', { value: duration, configurable: true });
  video.dispatchEvent(new Event('loadedmetadata'));
}

describe('loadVideoDuration', () => {
  beforeEach(() => {
    __resetVideoDurationsForTests();
    videos = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const el = create(tag);
      if (tag === 'video') {
        // jsdom does not implement media loading.
        (el as HTMLVideoElement).load = vi.fn();
        videos.push(el as HTMLVideoElement);
      }
      return el;
    }) as typeof document.createElement);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('reads at most two videos at a time, so the page keeps connections for everything else', async () => {
    const results = ['/videos/a.m4v', '/videos/b.m4v', '/videos/c.m4v'].map(loadVideoDuration);
    expect(videos).toHaveLength(2);

    answer(videos[0]!, 100);
    expect(await results[0]).toBe(100);
    expect(videos).toHaveLength(3);
    expect(videos[2]!.getAttribute('src')).toBe('/videos/c.m4v');
  });

  it('releases the element as soon as the metadata is in', async () => {
    const result = loadVideoDuration('/videos/a.m4v');
    answer(videos[0]!, 42);
    await result;
    expect(videos[0]!.hasAttribute('src')).toBe(false);
    expect(videos[0]!.load).toHaveBeenCalled();
  });

  it('gives up on a video that does not answer (NAS unmounted) and frees its slot', async () => {
    vi.useFakeTimers();
    const results = ['/videos/a.m4v', '/videos/b.m4v', '/videos/c.m4v'].map(loadVideoDuration);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await results[0]).toBeNull();
    expect(await results[1]).toBeNull();
    expect(videos).toHaveLength(3);
  });

  it('keeps a duration per URL and asks only once for the same video', async () => {
    const first = loadVideoDuration('/videos/a.m4v');
    const second = loadVideoDuration('/videos/a.m4v');
    expect(videos).toHaveLength(1);
    answer(videos[0]!, 7);
    expect(await first).toBe(7);
    expect(await second).toBe(7);
    expect(cachedVideoDuration('/videos/a.m4v')).toBe(7);
    expect(await loadVideoDuration('/videos/a.m4v')).toBe(7);
    expect(videos).toHaveLength(1);
  });

  it('tries a failed video again on the next call', async () => {
    const first = loadVideoDuration('/videos/a.m4v');
    videos[0]!.dispatchEvent(new Event('error'));
    expect(await first).toBeNull();
    void loadVideoDuration('/videos/a.m4v');
    expect(videos).toHaveLength(2);
  });
});
