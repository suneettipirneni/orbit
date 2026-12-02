import { Button } from "./button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "./components/ui/drawer";
import type { ReactNode } from "react";

interface DetailDrawerProps {
  inline: boolean;
  density?: "compact" | "default";
  title: string;
  description: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: () => HTMLElement | null;
  closeIcon: ReactNode;
  identity?: ReactNode;
  accessory?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}

export function DetailDrawer(props: DetailDrawerProps) {
  const compact = props.density === "compact";
  const title = props.inline ? (
    <h2 className="detail-title text-page">{props.title}</h2>
  ) : (
    <DrawerTitle>
      <span className="detail-title text-page">{props.title}</span>
    </DrawerTitle>
  );
  const details = (
    <>
      <DrawerHeader className={compact ? "px-3 pt-2" : undefined}>
        <div className="drawer-heading">
          {props.identity && <div className="drawer-identity">{props.identity}</div>}
          <div className="drawer-title-group">
            {!compact && title}
            {props.inline ? (
              <p className="text-sm text-muted-foreground">{props.description}</p>
            ) : (
              <DrawerDescription>{props.description}</DrawerDescription>
            )}
          </div>
          {props.accessory}
          {props.inline ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close details"
              onClick={() => props.onOpenChange(false)}
            >
              {props.closeIcon}
            </Button>
          ) : (
            <DrawerClose
              aria-label="Close details"
              render={<Button variant="ghost" size="icon-sm" />}
            >
              {props.closeIcon}
            </DrawerClose>
          )}
        </div>
      </DrawerHeader>
      <div className="drawer-body">
        {compact && title}
        {props.children}
      </div>
      {props.actions && (
        <DrawerFooter className="drawer-footer">
          <div className="drawer-actions">{props.actions}</div>
        </DrawerFooter>
      )}
    </>
  );

  if (props.inline) {
    return props.open ? (
      <aside
        data-density={props.density}
        className="detail-surface inline-detail"
        aria-label={props.title + " details"}
      >
        {details}
      </aside>
    ) : null;
  }
  return (
    <Drawer open={props.open} onOpenChange={props.onOpenChange} swipeDirection="right">
      <DrawerContent
        data-density={props.density}
        className="detail-drawer data-[swipe-axis=x]:[--drawer-content-width:min(24rem,calc(100vw-1rem))]"
        finalFocus={props.returnFocus}
      >
        {details}
      </DrawerContent>
    </Drawer>
  );
}
