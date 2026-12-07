/**
 * Parser for State-to-State Migration CSV data
 */

export interface MigrationNode {
  id: string;
  label: string;
  region?: string;
  division?: string;
}

// U.S. Census Bureau Regional Divisions
const STATE_REGIONS: Record<string, { region: string; division: string }> = {
  // Northeast - New England
  'Connecticut': { region: 'Northeast', division: 'New England' },
  'Maine': { region: 'Northeast', division: 'New England' },
  'Massachusetts': { region: 'Northeast', division: 'New England' },
  'New Hampshire': { region: 'Northeast', division: 'New England' },
  'Rhode Island': { region: 'Northeast', division: 'New England' },
  'Vermont': { region: 'Northeast', division: 'New England' },
  // Northeast - Mid-Atlantic
  'New Jersey': { region: 'Northeast', division: 'Mid-Atlantic' },
  'New York': { region: 'Northeast', division: 'Mid-Atlantic' },
  'Pennsylvania': { region: 'Northeast', division: 'Mid-Atlantic' },
  'Delaware': { region: 'Northeast', division: 'Mid-Atlantic' },
  'Maryland': { region: 'Northeast', division: 'Mid-Atlantic' },
  // Midwest - East North Central
  'Illinois': { region: 'Midwest', division: 'East North Central' },
  'Indiana': { region: 'Midwest', division: 'East North Central' },
  'Michigan': { region: 'Midwest', division: 'East North Central' },
  'Ohio': { region: 'Midwest', division: 'East North Central' },
  'Wisconsin': { region: 'Midwest', division: 'East North Central' },
  // Midwest - West North Central
  'Iowa': { region: 'Midwest', division: 'West North Central' },
  'Kansas': { region: 'Midwest', division: 'West North Central' },
  'Minnesota': { region: 'Midwest', division: 'West North Central' },
  'Missouri': { region: 'Midwest', division: 'West North Central' },
  'Nebraska': { region: 'Midwest', division: 'West North Central' },
  'North Dakota': { region: 'Midwest', division: 'West North Central' },
  'South Dakota': { region: 'Midwest', division: 'West North Central' },
  // South - South Atlantic
  'District of Columbia': { region: 'South', division: 'South Atlantic' },
  'Florida': { region: 'South', division: 'South Atlantic' },
  'Georgia': { region: 'South', division: 'South Atlantic' },
  'North Carolina': { region: 'South', division: 'South Atlantic' },
  'South Carolina': { region: 'South', division: 'South Atlantic' },
  'Virginia': { region: 'South', division: 'South Atlantic' },
  'West Virginia': { region: 'South', division: 'South Atlantic' },
  // South - East South Central
  'Alabama': { region: 'South', division: 'East South Central' },
  'Kentucky': { region: 'South', division: 'East South Central' },
  'Mississippi': { region: 'South', division: 'East South Central' },
  'Tennessee': { region: 'South', division: 'East South Central' },
  // South - West South Central
  'Arkansas': { region: 'South', division: 'West South Central' },
  'Louisiana': { region: 'South', division: 'West South Central' },
  'Oklahoma': { region: 'South', division: 'West South Central' },
  'Texas': { region: 'South', division: 'West South Central' },
  // West - Mountain
  'Arizona': { region: 'West', division: 'Mountain' },
  'Colorado': { region: 'West', division: 'Mountain' },
  'Idaho': { region: 'West', division: 'Mountain' },
  'Montana': { region: 'West', division: 'Mountain' },
  'Nevada': { region: 'West', division: 'Mountain' },
  'New Mexico': { region: 'West', division: 'Mountain' },
  'Utah': { region: 'West', division: 'Mountain' },
  'Wyoming': { region: 'West', division: 'Mountain' },
  // West - Pacific
  'Alaska': { region: 'West', division: 'Pacific' },
  'California': { region: 'West', division: 'Pacific' },
  'Hawaii': { region: 'West', division: 'Pacific' },
  'Oregon': { region: 'West', division: 'Pacific' },
  'Washington': { region: 'West', division: 'Pacific' },
};

// Region colors
export const REGION_COLORS: Record<string, string> = {
  'Northeast': '#3b82f6', // Blue
  'Midwest': '#f59e0b',   // Amber
  'South': '#ef4444',     // Red
  'West': '#10b981',      // Green
};

// Division colors (more granular than regions)
export const DIVISION_COLORS: Record<string, string> = {
  // Northeast
  'New England': '#60a5fa',      // Light Blue
  'Mid-Atlantic': '#3b82f6',     // Blue
  // Midwest
  'East North Central': '#fbbf24', // Light Amber
  'West North Central': '#f59e0b', // Amber
  // South
  'South Atlantic': '#f87171',   // Light Red
  'East South Central': '#ef4444', // Red
  'West South Central': '#dc2626', // Dark Red
  // West
  'Mountain': '#34d399',         // Light Green
  'Pacific': '#10b981',          // Green
};

export interface MigrationEdge {
  source: string;
  target: string;
  value: number;
  moe?: number; // Margin of error
}

export interface MigrationData {
  nodes: MigrationNode[];
  edges: MigrationEdge[];
}

/**
 * Parse the state-to-state migration CSV data.
 *
 * Accepts either the tidy layout produced by
 * scripts/convert-state-migration-xls-to-csv.mjs (one origin/destination pair
 * per row), or the raw U.S. Census table layout:
 * - Line 1-3: Headers (line 2 holds the "Residence 1 year ago" state names)
 * - Line 4+: One row per "Current residence in" state, with estimate/MOE pairs
 *   for each state of residence 1 year ago
 */
export function parseStateMigrationCSV(csvContent: string): MigrationData {
  const lines = csvContent.trim().split('\n');

  if (lines.length < 2) {
    throw new Error('Invalid CSV format: not enough data');
  }

  const header = parseCSVLine(lines[0]).map((cell) => cell.toLowerCase());
  if (header.includes('source_id') && header.includes('destination_id')) {
    return parseTidyMigrationCSV(lines);
  }

  return parseLegacyMigrationCSV(lines);
}

// Column labels in the raw Census table that are not U.S. states (or DC).
const LEGACY_NON_STATE_COLUMNS = new Set([
  'total',
  'puerto rico',
  'u.s. island area',
  'foreign country',
]);

/**
 * Raw Census layout. Rows are the CURRENT residence (the destination of the
 * move) and columns are the residence 1 YEAR AGO (the origin), so the cell at
 * row R, column C is the number of people who moved from C to R.
 *
 * Origin columns are located by their header label rather than by a fixed
 * stride: the Census sheet repeats the "Current residence in" label column
 * partway through (after Georgia and after Iowa), which shifts every later
 * estimate/MOE pair by one position.
 */
function parseLegacyMigrationCSV(lines: string[]): MigrationData {
  if (lines.length < 4) {
    throw new Error('Invalid legacy CSV format: needs at least 4 lines (3 headers + data)');
  }

  const stateHeaders = parseCSVLine(lines[1]);

  // Each origin state's estimate sits in the column under its name; its MOE
  // is in the next column.
  const originColumns: Array<{ label: string; index: number }> = [];
  for (let index = 1; index < stateHeaders.length; index++) {
    const label = stateHeaders[index]?.trim();
    if (!label) continue;
    if (label.includes('year ago')) continue;
    if (LEGACY_NON_STATE_COLUMNS.has(label.toLowerCase())) continue;
    originColumns.push({ label, index });
  }

  const nodes: MigrationNode[] = [];
  const edges: MigrationEdge[] = [];
  const nodeIds = new Set<string>();

  const ensureNode = (label: string, id: string) => {
    if (nodeIds.has(id)) return;
    nodeIds.add(id);
    const regionInfo = STATE_REGIONS[label];
    nodes.push({
      id,
      label,
      region: regionInfo?.region,
      division: regionInfo?.division,
    });
  };

  for (let i = 3; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    // Row label = "Current residence in" = destination.
    const destinationState = values[0]?.trim();

    if (!destinationState || destinationState === 'Puerto Rico') continue;

    const destinationId = normalizeStateName(destinationState);
    ensureNode(destinationState, destinationId);

    for (const { label: originState, index } of originColumns) {
      const originId = normalizeStateName(originState);
      if (originId === destinationId) {
        continue;
      }

      ensureNode(originState, originId);

      const estimate = parseNumberWithCommas(values[index]?.trim());
      if (estimate <= 0) continue;

      const edge: MigrationEdge = {
        source: originId,
        target: destinationId,
        value: estimate,
      };

      const moe = parseNumberWithCommas(values[index + 1]?.trim()?.replace('+/-', ''));
      if (moe > 0) {
        edge.moe = moe;
      }

      edges.push(edge);
    }
  }

  nodes.sort((a, b) => a.label.localeCompare(b.label));
  return { nodes, edges };
}

function parseTidyMigrationCSV(lines: string[]): MigrationData {
  const header = parseCSVLine(lines[0]).map((cell) => cell.trim().toLowerCase());

  const idxSourceId = header.indexOf('source_id');
  const idxSourceLabel = header.indexOf('source_label');
  const idxDestinationId = header.indexOf('destination_id');
  const idxDestinationLabel = header.indexOf('destination_label');
  const idxEstimate = header.indexOf('estimate');
  const idxMoe = header.indexOf('moe');

  if (
    idxSourceLabel === -1 ||
    idxDestinationLabel === -1 ||
    idxEstimate === -1
  ) {
    throw new Error('Invalid tidy CSV: missing required headers');
  }

  const nodes: MigrationNode[] = [];
  const edges: MigrationEdge[] = [];
  const nodeIds = new Set<string>();

  for (let lineIndex = 1; lineIndex < lines.length; lineIndex++) {
    const row = parseCSVLine(lines[lineIndex]);
    if (!row.length) continue;

    const sourceLabel = row[idxSourceLabel]?.trim();
    const destinationLabel = row[idxDestinationLabel]?.trim();
    if (!sourceLabel || !destinationLabel) continue;

    const sourceId = idxSourceId >= 0 && row[idxSourceId]
      ? row[idxSourceId].trim()
      : normalizeStateName(sourceLabel);
    const destinationId = idxDestinationId >= 0 && row[idxDestinationId]
      ? row[idxDestinationId].trim()
      : normalizeStateName(destinationLabel);

    const estimate = parseNumberWithCommas(row[idxEstimate]);
    if (!Number.isFinite(estimate) || estimate <= 0) continue;

    if (!nodeIds.has(sourceId)) {
      nodeIds.add(sourceId);
      const regionInfo = STATE_REGIONS[sourceLabel];
      nodes.push({
        id: sourceId,
        label: sourceLabel,
        region: regionInfo?.region,
        division: regionInfo?.division,
      });
    }

    if (!nodeIds.has(destinationId)) {
      nodeIds.add(destinationId);
      const regionInfo = STATE_REGIONS[destinationLabel];
      nodes.push({
        id: destinationId,
        label: destinationLabel,
        region: regionInfo?.region,
        division: regionInfo?.division,
      });
    }

    const edge: MigrationEdge = {
      source: sourceId,
      target: destinationId,
      value: estimate,
    };

    if (idxMoe !== -1) {
      const moe = parseNumberWithCommas(row[idxMoe]);
      if (Number.isFinite(moe) && moe > 0) {
        edge.moe = moe;
      }
    }

    edges.push(edge);
  }

  nodes.sort((a, b) => a.label.localeCompare(b.label));
  return { nodes, edges };
}

/**
 * Parse a CSV line, handling quoted values with commas
 */
function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);

  return result;
}

/**
 * Parse numbers that may contain commas and quotes
 */
function parseNumberWithCommas(str: string): number {
  if (!str) return 0;
  const cleaned = str.replace(/[",]/g, '');
  const num = Number.parseFloat(cleaned);
  return Number.isNaN(num) ? 0 : num;
}

/**
 * Normalize state name to create consistent IDs
 */
function normalizeStateName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .toUpperCase();
}

/**
 * Load CSV from URL
 */
export async function loadCSVFromUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load CSV: ${response.statusText}`);
  }
  return response.text();
}

