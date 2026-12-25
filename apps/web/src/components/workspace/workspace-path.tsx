import { createContext, useContext, type ReactNode, type Ref } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@orbit/ui/components/ui/breadcrumb";
import { SidebarTrigger, useSidebar } from "@orbit/ui/components/ui/sidebar";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Separator } from "@orbit/ui/components/ui/separator";
import type { LucideIcon } from "lucide-react";
import { screenIcons } from "./screen-icons";
import { nativeSidebar } from "../../lib/window-controls";

const titleIcons: Partial<Record<string, LucideIcon>> = {
  ...screenIcons,
  "Note types & templates": screenIcons["Note types"],
  "Filtered deck builder": screenIcons["Deck builder"],
};

export function WorkspaceSidebarToggle() {
  const { isMobile, open, openMobile } = useSidebar();
  const expanded = isMobile ? openMobile : open;
  return (
    <SidebarTrigger
      className="rail-toggle hover:bg-transparent aria-expanded:bg-transparent"
      aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
      aria-expanded={expanded}
      aria-controls="workspace-nav"
    />
  );
}

export const WorkspaceLocation = createContext<{
  profile: string;
  home: () => void;
  error?: string;
} | null>(null);

interface Props {
  /** Heading shown to the user. */
  title: string;
  /** Additional information for this item. */
  detail?: ReactNode;
  /** Additional controls for this view. */
  tools?: ReactNode;
  /** Show editing tools next to the content. */
  inlineTools?: boolean;
  /** Content rendered inside this component. */
  children?: ReactNode;
  /** Returns to the card browser. */
  backToBrowser?: () => void;
  /** Identifier of the heading. */
  headingId?: string;
  /** Element used to focus the heading. */
  headingRef?: Ref<HTMLHeadingElement>;
}

// Include wrapped actions and the browser's search row in the scroll inset.
function measureToolbar(header: HTMLElement | null) {
  if (!header || !nativeSidebar) return;
  const toolbar = header.closest(".browser-controls") ?? header;
  const parent = toolbar.parentElement!;
  const observer = new ResizeObserver(([entry]) => {
    parent.style.setProperty("--toolbar-height", entry.borderBoxSize[0].blockSize + "px");
  });
  observer.observe(toolbar, { box: "border-box" });
  return () => {
    observer.disconnect();
    parent.style.removeProperty("--toolbar-height");
  };
}

export function WorkspacePath({
  title,
  detail,
  tools,
  inlineTools = false,
  children,
  backToBrowser,
  headingId,
  headingRef,
}: Props) {
  const location = useContext(WorkspaceLocation);
  const Icon = Object.hasOwn(titleIcons, title) ? titleIcons[title] : undefined;
  return (
    <>
      <header ref={measureToolbar} className="workspace-path" data-workspace-toolbar="">
        <div className="workspace-location">
          {!nativeSidebar && (
            <>
              <WorkspaceSidebarToggle />
              <Separator orientation="vertical" className="h-4 data-vertical:self-center" />
            </>
          )}
          <Breadcrumb className="min-w-0">
            <BreadcrumbList>
              {backToBrowser && (
                <>
                  <BreadcrumbItem>
                    <BreadcrumbLink
                      href="#card-browser"
                      aria-label="Back to card browser"
                      onClick={(event) => {
                        event.preventDefault();
                        backToBrowser();
                      }}
                    >
                      Card browser
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                </>
              )}
              <BreadcrumbItem>
                <h1
                  className="text-object"
                  id={headingId}
                  ref={headingRef}
                  tabIndex={headingRef ? -1 : undefined}
                >
                  <BreadcrumbPage className="workspace-title font-semibold text-ink">
                    {Icon && <Icon aria-hidden="true" />}
                    {title}
                  </BreadcrumbPage>
                </h1>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          {detail && <div className="workspace-context">{detail}</div>}
          {children && <div className="workspace-commands ml-auto">{children}</div>}
        </div>
        {tools && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5">
            {tools && (
              <div className={inlineTools ? "min-w-52 flex-1" : "w-full min-w-0"}>{tools}</div>
            )}
          </div>
        )}
      </header>
      {location?.error && (
        <Alert variant="destructive">
          <AlertDescription>{location.error}</AlertDescription>
        </Alert>
      )}
    </>
  );
}
