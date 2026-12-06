import { Slot } from "expo-router";

export default function SettingsWebLayout() {
  return (
    <div className="flex-1 overflow-y-auto bg-surface-page dark:bg-dark-surface-page">
      <div className="max-w-[640px] mx-auto px-4 md:px-6 py-8">
        <Slot />
      </div>
    </div>
  );
}
