import { Plus, Search } from "lucide";
import { createContext, useContext, type ReactNode } from "react";
import { useS } from "../data";
import { Icon, IconButton } from "../parts/base";

export type Shell = { newCard: (options?: { day?: string; organizationId?: string }) => void; search: () => void; newBoard: () => void; account: ReactNode; /** The workspace's name, which opens the others. */ switcher: ReactNode };
export const ShellContext = createContext<Shell>(null as unknown as Shell);
export const useShell = () => useContext(ShellContext);

/** The bar above every screen: where you are on the left, what you can add on the right. */
export function Head({ title, children, before, tools, action }: { title: ReactNode; before?: ReactNode; children?: ReactNode; tools?: ReactNode; /** In place of "add a card". */ action?: ReactNode }) {
  const s = useS();
  const { newCard, search, account } = useShell();
  return (
    <header className="space-y-3 px-2.5 pt-4 pb-3 max-md:space-y-1.5 max-md:pb-1.5 max-md:pt-[calc(.375rem+env(safe-area-inset-top))] md:px-6">
      <div className="flex min-h-9 items-center gap-2 max-md:gap-1">
        {before}
        <h1 className="min-w-0 truncate text-xl max-md:text-lg font-semibold tracking-[-.01em]">{title}</h1>
        <span className="flex-1" />
        <span className="flex items-center gap-2 max-md:hidden">{tools}</span>
        <IconButton of={Search} label={s.searchShort} onClick={search} className="max-md:w-9 md:hidden" />
        {action !== undefined ? action : <button type="button" className="btn btn-primary btn-sm max-md:btn-md max-md:btn-square gap-1.5" aria-label={s.addCard} onClick={() => newCard()}><Icon of={Plus} size={18} /><span className="max-md:hidden">{s.newCard}</span></button>}
        <span className="md:hidden">{account}</span>
      </div>
      {tools && <div className="flex items-center gap-2 md:hidden">{tools}</div>}
      {children}
    </header>
  );
}
