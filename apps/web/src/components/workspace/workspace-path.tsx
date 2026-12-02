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

export const WorkspaceLocation = createContext<{
  profile: string;
  home: () => void;
  error?: string;
} | null>(null);

interface Props {
  title: string;
  detail?: ReactNode;
  tools?: ReactNode;
  inlineTools?: boolean;
  children?: ReactNode;
  backToBrowser?: () => void;
  headingId?: string;
  headingRef?: Ref<HTMLHeadingElement>;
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
  const { isMobile, open, openMobile } = useSidebar();
  const expanded = isMobile ? openMobile : open;
  return (
    <>
      <header className="workspace-path" data-workspace-toolbar="">
        <div className="workspace-location">
          <SidebarTrigger
            className="rail-toggle"
            aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
            aria-expanded={expanded}
            aria-controls="workspace-nav"
          />
          <Separator orientation="vertical" className="h-4 data-vertical:self-center" />
          <Breadcrumb className="min-w-0">
            <BreadcrumbList>
              {location && (
                <>
                  <BreadcrumbItem className="hidden max-w-28 min-[921px]:inline-flex @max-[1100px]/browser:hidden">
                    <BreadcrumbLink
                      className="truncate"
                      href="#deck-library"
                      onClick={(event) => {
                        event.preventDefault();
                        location.home();
                      }}
                    >
                      {location.profile}
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden min-[921px]:block @max-[1100px]/browser:hidden" />
                </>
              )}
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
                <h1 id={headingId} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
                  <BreadcrumbPage>{title}</BreadcrumbPage>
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
