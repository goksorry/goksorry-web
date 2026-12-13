"use client";

import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFeedSelection } from "@/components/feed-selection-provider";
import {
  SOURCE_GROUPS,
  SOURCE_GROUP_IDS,
  type SourceGroupId
} from "@/lib/feed-source-groups";
import { serializeSourceGroupSelection } from "@/lib/feed-source-groups";

const buildFeedHref = ({ groupIds, baseSearch }: { groupIds: SourceGroupId[]; baseSearch: string }): string => {
  const params = new URLSearchParams(baseSearch);
  const serializedGroups = serializeSourceGroupSelection(groupIds);
  if (serializedGroups) {
    params.set("channels", serializedGroups);
  } else {
    params.delete("channels");
  }
  params.delete("channel");
  params.delete("source");
  const query = params.toString();
  return query ? `/?${query}` : "/";
};

export function FeedFilterControls({ selectedGroupIds }: { selectedGroupIds: SourceGroupId[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeGroupIds, setOptimisticGroupIds } = useFeedSelection();
  const [pendingGroupIds, setPendingGroupIds] = useState<SourceGroupId[]>(selectedGroupIds);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingApply = useRef<(() => void) | null>(null);

  const selectedKey = useMemo(() => activeGroupIds.join(","), [activeGroupIds]);

  useEffect(() => {
    setPendingGroupIds(activeGroupIds);
  }, [selectedKey, activeGroupIds]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
      // Closing the surrounding dialog right after a change must still apply it.
      pendingApply.current?.();
      pendingApply.current = null;
    };
  }, []);

  const scheduleApply = (nextGroupIds: SourceGroupId[]) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    setOptimisticGroupIds(nextGroupIds);
    const apply = () => {
      pendingApply.current = null;
      startTransition(() => {
        router.push(buildFeedHref({ groupIds: nextGroupIds, baseSearch: searchParams.toString() }), { scroll: false });
      });
    };
    pendingApply.current = apply;
    debounceRef.current = setTimeout(apply, 500);
  };

  const onToggleGroup = (groupId: SourceGroupId) => {
    const nextGroupIds = pendingGroupIds.includes(groupId)
      ? pendingGroupIds.filter((item) => item !== groupId)
      : SOURCE_GROUP_IDS.filter((item) => item === groupId || pendingGroupIds.includes(item));

    setPendingGroupIds(nextGroupIds);
    scheduleApply(nextGroupIds);
  };

  const groupButtons = SOURCE_GROUPS.map((group) => (
    <button
      key={group.id}
      type="button"
      className={`filter-chip ${pendingGroupIds.includes(group.id) ? "filter-chip-active" : ""}`}
      aria-pressed={pendingGroupIds.includes(group.id)}
      onClick={() => onToggleGroup(group.id)}
    >
      {group.shortLabel}
    </button>
  ));

  return <div className="feed-channel-buttons feed-source-grid" role="group" aria-label="출처 선택">{groupButtons}</div>;
}
