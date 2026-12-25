/** Fake messages of varying widths while the conversation loads. */
export function ChatSkeleton() {
  const line = 'h-4 rounded-md bg-surface-muted dark:bg-dark-surface-muted';
  return (
    <div className="flex animate-pulse flex-col gap-3 px-3 py-4">
      <div className="flex w-3/4 flex-col gap-2 self-start">
        <div className={`${line} w-full`} />
        <div className={`${line} w-[85%]`} />
        <div className={`${line} w-[60%]`} />
      </div>
      <div className={`${line} w-[55%] self-end`} />
      <div className="flex w-[65%] flex-col gap-2 self-start">
        <div className={`${line} w-full`} />
        <div className={`${line} w-[90%]`} />
      </div>
    </div>
  );
}
