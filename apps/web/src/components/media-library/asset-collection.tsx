import { Card } from "@orbit/ui/components/ui/card";
import { Button } from "@orbit/ui/button";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { Check } from "lucide-react";
import type { MediaFile } from "@orbit/contracts";
import { fileSize, dateTime } from "../backups/format";
import { MediaArt, mediaIcons } from "./media-art";

interface AssetCollectionProps {
  /** Files included in the current scope. */
  files: MediaFile[];
  /** Profile that owns this collection or request. */
  profile: string;
  /** Ordered entries to display. */
  list: boolean;
  /** Current selection in the asset collection. */
  selected?: string;
  /** Reports the chosen item to the owner. */
  select: (file: MediaFile) => void;
}

export function AssetCollection({ files, profile, list, selected, select }: AssetCollectionProps) {
  if (list)
    return (
      <div className="table-scroll">
        <Table aria-label="Media files" className="media-table">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Filename</TableHead>
              <TableHead scope="col">Type</TableHead>
              <TableHead scope="col" data-numeric>
                Size
              </TableHead>
              <TableHead scope="col" data-numeric>
                Modified
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {files.map((file) => {
              const Icon = mediaIcons[file.kind];
              return (
                <TableRow
                  key={file.name}
                  className={file.name === selected ? "selected" : undefined}
                  data-state={file.name === selected ? "selected" : undefined}
                  onClick={() => select(file)}
                >
                  <TableHead scope="row">
                    <Button
                      variant="ghost"
                      className="justify-start gap-2.5 px-0 hover:bg-transparent"
                      id={"media-" + file.name}
                      title={file.name}
                      aria-pressed={selected === file.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        select(file);
                      }}
                    >
                      <span className="media-format" data-kind={file.kind}>
                        <Icon aria-hidden="true" />
                      </span>
                      <span className="truncate">{file.name}</span>
                    </Button>
                  </TableHead>
                  <TableCell>{file.kind}</TableCell>
                  <TableCell data-numeric>{fileSize(file.size)}</TableCell>
                  <TableCell data-numeric>{dateTime(file.modified)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    );
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(172px,100%),1fr))] content-start gap-4">
      {files.map((file) => (
        <Card key={file.name} className="gap-0 py-0">
          <Button
            variant="ghost"
            type="button"
            className="media-tile relative grid h-auto min-w-0 grid-cols-1 content-start items-start justify-items-stretch gap-0 overflow-hidden p-0 text-left whitespace-normal rounded-none aria-pressed:bg-selected/30 focus-visible:ring-inset"
            key={file.name}
            id={"media-" + file.name}
            aria-label={file.name}
            title={file.name}
            aria-pressed={file.name === selected}
            onClick={() => select(file)}
          >
            <MediaArt profile={profile} file={file} />
            {file.name === selected && (
              <span className="tile-check">
                <Check />
              </span>
            )}
            <strong>{file.name}</strong>
            <small>
              {file.name.includes(".") ? file.name.split(".").at(-1)?.toUpperCase() : file.kind} ·{" "}
              {fileSize(file.size)}
            </small>
          </Button>
        </Card>
      ))}
    </div>
  );
}
