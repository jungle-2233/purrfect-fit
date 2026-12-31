import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DogProfile } from "@/entities/pet/types";
import { fetchPosts } from "../api";
import { ALL_POSTS } from "../text";
import type { FeedView, PhotoPost } from "../types";

const PAGE = 5;

/** 상품을 보러 가기 전에 보던 자리. top은 그 글이 화면 위에서 떨어져 있던 거리다. */
type Place = { view: FeedView; count: number; postId: string; top: number };
let left: Place | null = null;

/** 피드의 글과 조건. 이어서 불러오고, 상품을 보고 돌아오면 보던 자리에서 다시 시작한다. */
export function useFeed(dog: DogProfile | null) {
  const [start] = useState(left);
  const [view, setView] = useState(start?.view ?? ALL_POSTS);
  const [items, setItems] = useState<PhotoPost[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isFailed, setIsFailed] = useState(false);
  const current = useRef(view);
  const latest = useRef(0);
  const isLoading = useRef(false);

  const load = useCallback((next: FeedView, before: PhotoPost[], limit: number) => {
    const request = ++latest.current; // 조건을 빨리 바꾸면 마지막 답만 쓴다
    isLoading.current = true;
    return fetchPosts(next, dog, before.length, limit)
      .then((page) => {
        if (request !== latest.current) return;
        isLoading.current = false;
        const seen = new Set(before.map(({ postId }) => postId)); // 보는 동안 새 글이 올라오면 같은 글이 다시 올 수 있다
        const added = page.items.filter(({ postId }) => !seen.has(postId));
        // 기다리는 동안 누른 좋아요와 신고가 남도록 지금 목록에 더한다
        setItems((now) => [...(before.length > 0 ? now ?? [] : []), ...added]);
        setHasMore(page.hasMore);
        setIsFailed(false);
      })
      .catch((error: unknown) => {
        if (request !== latest.current) return;
        isLoading.current = false;
        console.error("커뮤니티 글을 불러오지 못했어요.", error);
        setIsFailed(true);
      });
  }, [dog]);

  useEffect(() => {
    void load(current.current, [], Math.max(PAGE, start?.count ?? 0));
    return () => {
      latest.current += 1;
    };
  }, [load, start]);

  useLayoutEffect(() => {
    if (!items || !left || left !== start) return;
    const post = document.getElementById(left.postId);
    if (post) window.scrollBy({ top: post.getBoundingClientRect().top - left.top, behavior: "instant" });
    left = null;
  }, [items, start]);

  const change = (next: Partial<FeedView>) => {
    const changed = { ...view, ...next };
    setView(changed);
    current.current = changed;
    setItems(null);
    setIsFailed(false);
    return load(changed, [], PAGE);
  };

  return {
    view, items, hasMore, isFailed, change,
    more: () => {
      if (!isLoading.current) void load(view, items ?? [], PAGE);
    },
    replace: (postId: string, edit: (post: PhotoPost) => PhotoPost) =>
      setItems((posts) => posts && posts.map((post) => (post.postId === postId ? edit(post) : post))),
    /** 보고 있는 글의 사진 주소만 새로 받는다. */
    refreshPhotos: async () => {
      const page = await fetchPosts(view, dog, 0, items?.length ?? 0);
      const urls = new Map(page.items.map(({ postId, imageUrls }) => [postId, imageUrls]));
      setItems((posts) => posts && posts.map((post) => ({ ...post, imageUrls: urls.get(post.postId) ?? post.imageUrls })));
    },
    drop: (postId: string) => setItems((posts) => posts && posts.filter((post) => post.postId !== postId)),
    /** 상품을 보러 갈 때 보던 자리를 적어 둔다. */
    leave: (postId: string) => {
      const top = document.getElementById(postId)?.getBoundingClientRect().top ?? 0;
      left = { view, count: items?.length ?? 0, postId, top };
    },
  };
}
