const references = [
  [
    "Untitled UI",
    "Table headers and rows",
    "The queue keeps search and filters with its heading. Deck icons, numeric columns and row actions share fixed alignment.",
    "https://www.untitledui.com/react/components/tables",
  ],
  [
    "Kumo UI",
    "Resource tables",
    "A single framed surface joins the toolbar and table, with separate treatment for hover and selection.",
    "https://kumo-ui.com/components/table/",
  ],
  [
    "Gr8r Studio",
    "Desktop workspace",
    "Quiet navigation, aligned content edges and lighter internal dividers keep the work surface dominant.",
    "https://github.com/gr8rstudio/gr8r-studio/blob/main/docs/preview.png",
  ],
  [
    "Untitled UI blocks",
    "Dashboard 01",
    "The summary sits directly above the time series. Smaller labels and aligned secondary figures leave the chart as the focus.",
    "https://www.untitledui.com/react/iframe/dashboards/dashboard-01",
  ],
  [
    "Untitled UI settings",
    "Settings 01",
    "Export fields use a common label column, with helper text aligned under its control.",
    "https://www.untitledui.com/react/iframe/settings-pages/settings-01",
  ],
  [
    "Untitled UI",
    "Metric components",
    "A muted label sits above each total. The two measures share a baseline and leave a separate space for their trends on wide screens.",
    "https://www.untitledui.com/components/metrics",
  ],
  [
    "Kumo UI",
    "Button variants",
    "Primary actions have a fine top highlight and a shallow lower edge. Secondary actions use a flat neutral fill.",
    "https://kumo-ui.com/components/button/",
  ],
  [
    "Linear",
    "Issue selection",
    "Checked rows share a continuous tint. Bulk commands sit below the list so the table header stays in place.",
    "https://linear.app/docs/creating-issues#select-issues",
  ],
  [
    "Cloudflare",
    "Observability",
    "Small trends sit beside their totals. Orbit plots actual review counts and time for the selected period.",
    "https://blog.cloudflare.com/one-observability-platform/",
  ],
  [
    "Vercel",
    "Observability",
    "A short chart legend and quiet axes leave room for the data. The review log provides the row-level detail below.",
    "https://vercel.com/docs/observability",
  ],
  [
    "Stripe",
    "Payments analytics",
    "Choosing Reviews or Review time changes the chart. The highlighted metric makes the chart’s unit visible at a glance.",
    "https://docs.stripe.com/payments/analytics",
  ],
  [
    "OpenAI",
    "Usage export",
    "File type and scope align in label–value rows. Export options share one group above a single Save as action.",
    "https://help.openai.com/en/articles/20001072-exporting-monthly-usage-details-from-the-api-usage-dashboard",
  ],
];
export function ProductReferences() {
  return (
    <dl className="reference-list">
      {references.map(([brand, title, application, url]) => (
        <div key={brand}>
          <dt>{brand}</dt>
          <dd>
            {application} <a href={url}>{title} ↗</a>
          </dd>
        </div>
      ))}
    </dl>
  );
}
