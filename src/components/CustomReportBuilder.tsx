import React, { useState } from 'react';
import { 
  PlusIcon, 
  XIcon, 
  SettingsIcon,
  BarChart3Icon,
  PieChartIcon,
  LineChartIcon,
  GridIcon,
  FileTextIcon,
  TrendingUpIcon,
  DollarSignIcon,
  CalendarIcon,
  SaveIcon
} from './icons';
import DatePicker from './common/DatePicker';
import GroupedAccountOptions from './common/GroupedAccountOptions';
import { useApp } from '../contexts/AppContextSupabase';
import { useNotifications } from '../contexts/NotificationContext';

/**
 * The report shapes, re-exported from where they now live.
 *
 * They were DECLARED here while a report's only home was one localStorage key
 * that one screen wrote and one screen read. A report is a row in the store
 * now, so the data seam names it — and a seam that imported its vocabulary from
 * this file would drag React, `useApp` and every icon below into the type graph
 * of a layer that reaches none of them. `src/types/index.ts` says the rest.
 *
 * Re-exported rather than moved-and-repointed because a dozen modules import
 * these four names from here, and a rename spread across a dozen files in the
 * same commit as a behaviour change is a diff nobody can review.
 */
import type {
  ConfigValue,
  CustomReport,
  ReportComponent,
  ReportComponentConfig,
  ReportComponentType
} from '../types';

export type {
  CustomReport,
  ReportComponent,
  ReportComponentConfig,
  ReportComponentType
};

// Available components catalog
const COMPONENT_CATALOG: Array<{
  type: ReportComponentType;
  name: string;
  description: string;
  icon: React.FC<{ size?: number; className?: string }>;
  defaultConfig: ReportComponentConfig;
}> = [
  {
    type: 'summary-stats',
    name: 'Summary Statistics',
    description: 'Key financial metrics overview',
    icon: TrendingUpIcon,
    defaultConfig: {
      metrics: ['income', 'expenses', 'netIncome', 'savingsRate']
    }
  },
  {
    type: 'line-chart',
    name: 'Line Chart',
    description: 'Trends over time',
    icon: LineChartIcon,
    defaultConfig: {
      dataType: 'income-vs-expenses',
      showLegend: true,
      showDataLabels: false
    }
  },
  {
    type: 'pie-chart',
    name: 'Pie Chart',
    description: 'Category breakdown',
    icon: PieChartIcon,
    defaultConfig: {
      dataType: 'expenses-by-category',
      showPercentages: true,
      limit: 10
    }
  },
  {
    type: 'bar-chart',
    name: 'Bar Chart',
    description: 'Comparisons',
    icon: BarChart3Icon,
    defaultConfig: {
      dataType: 'monthly-expenses',
      orientation: 'vertical'
    }
  },
  {
    type: 'table',
    name: 'Data Table',
    description: 'Detailed tabular data',
    icon: GridIcon,
    defaultConfig: {
      dataType: 'top-transactions',
      limit: 20,
      sortBy: 'amount',
      sortOrder: 'desc'
    }
  },
  {
    type: 'text-block',
    name: 'Text Block',
    description: 'Custom text or notes',
    icon: FileTextIcon,
    defaultConfig: {
      content: '',
      fontSize: 'medium'
    }
  },
  {
    type: 'category-breakdown',
    name: 'Category Analysis',
    description: 'Detailed category breakdown',
    icon: DollarSignIcon,
    defaultConfig: {
      showSubcategories: true,
      comparisonType: 'budget'
    }
  },
  {
    type: 'date-comparison',
    name: 'Period Comparison',
    description: 'Compare different time periods',
    icon: CalendarIcon,
    defaultConfig: {
      periods: ['current', 'previous'],
      metric: 'netIncome'
    }
  }
];

interface CustomReportBuilderProps {
  report?: CustomReport;
  onSave: (report: CustomReport) => void;
  onCancel: () => void;
}

export default function CustomReportBuilder({ 
  report, 
  onSave, 
  onCancel 
}: CustomReportBuilderProps): React.JSX.Element {
  const { accounts, categories, tags } = useApp();
  const { addNotification } = useNotifications();
  
  const [reportName, setReportName] = useState(report?.name || '');
  const [reportDescription, setReportDescription] = useState(report?.description || '');
  const [components, setComponents] = useState<ReportComponent[]>(report?.components || []);
  const createInitialFilters = (): CustomReport['filters'] => {
    if (report?.filters) {
      return {
        ...report.filters,
        accounts: report.filters.accounts ?? [],
        categories: report.filters.categories ?? [],
        tags: report.filters.tags ?? []
      };
    }
    return {
      dateRange: 'month' as const,
      accounts: [] as string[],
      categories: [] as string[],
      tags: [] as string[]
    };
  };
  const [filters, setFilters] = useState<CustomReport['filters']>(() => createInitialFilters());
  const [editingComponent, setEditingComponent] = useState<string | null>(null);
  const [showCatalog, setShowCatalog] = useState(false);

  const moveComponent = (fromIndex: number, direction: 'up' | 'down') => {
    setComponents(prev => {
      const toIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1;
      if (toIndex < 0 || toIndex >= prev.length) {
        return prev;
      }

      const next = [...prev];
      const [movedItem] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, movedItem);
      return next;
    });
  };

  const addComponent = (type: ReportComponentType) => {
    const catalogItem = COMPONENT_CATALOG.find(c => c.type === type);
    if (!catalogItem) return;

    const newComponent: ReportComponent = {
      id: `component-${Date.now()}`,
      type,
      title: catalogItem.name,
      config: { ...catalogItem.defaultConfig },
      width: 'full'
    };

    setComponents(prev => [...prev, newComponent]);
    setEditingComponent(newComponent.id);
    setShowCatalog(false);
  };

  const updateComponent = (id: string, updates: Partial<ReportComponent>) => {
    setComponents(prev => prev.map(comp => 
      comp.id === id ? { ...comp, ...updates } : comp
    ));
  };

  const removeComponent = (id: string) => {
    setComponents(prev => prev.filter(comp => comp.id !== id));
    if (editingComponent === id) {
      setEditingComponent(null);
    }
  };

  const handleComponentTitleChange = (componentId: string, title: string) => {
    setComponents(prev => prev.map(component => 
      component.id === componentId ? { ...component, title } : component
    ));
  };

  const handleComponentConfigChange = (componentId: string, key: string, value: ConfigValue) => {
    setComponents(prev => prev.map(component => 
      component.id === componentId
        ? { ...component, config: { ...component.config, [key]: value } }
        : component
    ));
  };

  const handleDateRangeChange = (range: CustomReport['filters']['dateRange']) => {
    setFilters(prev => ({
      ...prev,
      dateRange: range,
      ...(range !== 'custom'
        ? { customStartDate: undefined, customEndDate: undefined }
        : {})
    }));
  };

  const handleCustomStartDateChange = (value: string) => {
    setFilters(prev => ({ ...prev, customStartDate: value || undefined }));
  };

  const handleCustomEndDateChange = (value: string) => {
    setFilters(prev => ({ ...prev, customEndDate: value || undefined }));
  };

  const handleAccountSelection = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const selected = Array.from(event.target.selectedOptions, option => option.value);
    setFilters(prev => ({ ...prev, accounts: selected }));
  };

  const handleCategorySelection = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const selected = Array.from(event.target.selectedOptions, option => option.value);
    setFilters(prev => ({ ...prev, categories: selected }));
  };

  const handleTagSelection = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const selected = Array.from(event.target.selectedOptions, option => option.value);
    setFilters(prev => ({ ...prev, tags: selected }));
  };

  const formatConfigLabel = (key: string) => key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (str) => str.toUpperCase());

  const renderConfigControls = (component: ReportComponent): React.ReactNode => {
    const entries = Object.entries(component.config) as Array<[string, ConfigValue]>;
    if (entries.length === 0) {
      return (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          No configurable options available for this component.
        </p>
      );
    }

    return entries.map(([key, value]) => {
      const label = formatConfigLabel(key);

      if (typeof value === 'boolean') {
        return (
          <label
            key={key}
            className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"
          >
            <input
              type="checkbox"
              checked={value}
              onChange={(event) => handleComponentConfigChange(component.id, key, event.target.checked)}
              className="rounded"
            />
            {label}
          </label>
        );
      }

      if (typeof value === 'number') {
        return (
          <div key={key} className="space-y-1">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
              {label}
            </label>
            <input
              type="number"
              value={value}
              onChange={(event) => handleComponentConfigChange(component.id, key, Number(event.target.value))}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg"
            />
          </div>
        );
      }

      if (typeof value === 'string' || value === null) {
        const inputValue = value ?? '';
        const isLongForm = inputValue.length > 80 || key.toLowerCase().includes('content');
        const commonProps = {
          value: inputValue,
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            handleComponentConfigChange(
              component.id,
              key,
              value === null && event.target.value.trim() === '' ? null : event.target.value
            ),
          className: 'w-full px-3 py-2 text-sm bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg'
        };

        return (
          <div key={key} className="space-y-1">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
              {label}
            </label>
            {isLongForm ? (
              <textarea {...commonProps} rows={3} />
            ) : (
              <input {...commonProps} type="text" />
            )}
          </div>
        );
      }

      if (Array.isArray(value)) {
        const joined = value.join(', ');
        return (
          <div key={key} className="space-y-1">
            <label className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
              {label}
            </label>
            <input
              type="text"
              value={joined}
              onChange={(event) =>
                handleComponentConfigChange(
                  component.id,
                  key,
                  event.target.value
                    .split(',')
                    .map(entry => entry.trim())
                    .filter(Boolean)
                )
              }
              className="w-full px-3 py-2 text-sm bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg"
              placeholder="Comma-separated values"
            />
          </div>
        );
      }

      return null;
    });
  };

  const handleSave = () => {
    if (!reportName.trim()) {
      addNotification({
        type: 'error',
        title: 'Report name required',
        message: 'Please enter a name for your report'
      });
      return;
    }

    const customReport: CustomReport = {
      // A BLANK ID FOR A NEW REPORT, and the store is what mints the real one.
      //
      // This used to be `report-${Date.now()}`. That was fine while a report's
      // only home was a localStorage array keyed by nothing, and it stopped
      // being fine the moment reports became rows: the id is a `uuid` column in
      // the cloud, which cannot hold `report-1755000000000` at all.
      //
      // `''` is not a new convention invented here — the reports page has always
      // seeded its three Quick Start templates with `id: ''`, and
      // `saveCustomReport` reads it as "create this" for both.
      //
      // `||` rather than `??`, deliberately: a template arrives carrying `''`
      // and must stay a create, which `??` would defeat by passing the empty
      // string through as a stated id.
      id: report?.id || '',
      name: reportName,
      description: reportDescription,
      components,
      filters,
      createdAt: report?.createdAt || new Date(),
      updatedAt: new Date()
    };

    onSave(customReport);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="p-6 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            {report ? 'Edit Report' : 'Create Custom Report'}
          </h2>
          <div className="flex gap-2">
            <button
              onClick={onCancel}
              className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="flex items-center gap-2 px-4 py-2 bg-[#1a2332] text-white rounded-lg hover:bg-[#1a2332]/90"
            >
              <SaveIcon size={16} />
              Save Report
            </button>
          </div>
        </div>
        
        {/* Report Details */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Report Name
            </label>
            <input
              type="text"
              value={reportName}
              onChange={(e) => setReportName(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg"
              placeholder="Monthly Financial Summary"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Description
            </label>
            <input
              type="text"
              value={reportDescription}
              onChange={(e) => setReportDescription(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg"
              placeholder="Overview of monthly income, expenses, and savings"
            />
          </div>
        </div>
      </div>

      {/* Global Filters */}
      <div className="p-4 bg-gray-100 dark:bg-gray-700/70 border-b border-gray-300 dark:border-gray-500">
        <h3 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
          Report Filters
        </h3>
        {/* items-start keeps the single-choice controls at their natural
            height instead of stretching them to match the taller lists. */}
        <div className="flex flex-wrap items-start gap-3">
          <select
            value={filters.dateRange}
            onChange={(e) => handleDateRangeChange(e.target.value as CustomReport['filters']['dateRange'])}
            className="px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
          >
            <option value="month">This Month</option>
            <option value="quarter">This Quarter</option>
            <option value="year">This Year</option>
            <option value="custom">Custom Range</option>
          </select>
          
          {/* dd/mm/yyyy everywhere — a native date input renders in the
              browser's locale, not the app's. */}
          {filters.dateRange === 'custom' && (
            <>
              <div className="w-40">
                <DatePicker
                  value={filters.customStartDate || ''}
                  onChange={handleCustomStartDateChange}
                  className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
                  aria-label="Report start date"
                />
              </div>
              <div className="w-40">
                <DatePicker
                  value={filters.customEndDate || ''}
                  onChange={handleCustomEndDateChange}
                  className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
                  aria-label="Report end date"
                />
              </div>
            </>
          )}

          {accounts.length > 0 && (
            <select
              multiple
              size={9}
              value={filters.accounts ?? []}
              onChange={handleAccountSelection}
              className="px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm min-w-[160px] max-w-full"
            >
              {/* The app's account sections, alphabetical inside each: a
                  multi-select is where a flat list of sixty hurts most, since
                  the user is picking several and has to find each one. */}
              <GroupedAccountOptions accounts={accounts} />
            </select>
          )}

          {categories.length > 0 && (
            <select
              multiple
              size={9}
              value={filters.categories ?? []}
              onChange={handleCategorySelection}
              className="px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm min-w-[160px] max-w-full"
            >
              {categories.map(category => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          )}

          {tags && tags.length > 0 && (
            <select
              multiple
              size={9}
              value={filters.tags ?? []}
              onChange={handleTagSelection}
              className="px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm min-w-[160px] max-w-full"
            >
              {tags.map(tag => (
                <option key={tag.id} value={tag.name}>
                  {tag.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Report Canvas */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="space-y-4 min-h-[200px]">
          {components.map((component, index) => {
            const catalogItem = COMPONENT_CATALOG.find(c => c.type === component.type);
            const isEditing = editingComponent === component.id;

            return (
              <div
                key={component.id}
                className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700"
              >
                <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
                  <div className="flex items-center gap-3">
                    <div className="flex flex-col gap-1">
                      <button
                        onClick={() => moveComponent(index, 'up')}
                        disabled={index === 0}
                        className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Move up"
                      >
                        ▲
                      </button>
                      <button
                        onClick={() => moveComponent(index, 'down')}
                        disabled={index === components.length - 1}
                        className="p-1 text-gray-400 hover:text-gray-600 disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Move down"
                      >
                        ▼
                      </button>
                    </div>
                    <div>
                      <h4 className="font-medium text-gray-900 dark:text-white">
                        {component.title}
                      </h4>
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        {catalogItem?.description ?? 'Custom component'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={component.width}
                      onChange={(event) => {
                        const nextWidth = event.target.value as ReportComponent['width'];
                        updateComponent(component.id, { width: nextWidth });
                      }}
                      className="px-2 py-1 text-sm bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded"
                    >
                      <option value="full">Full Width</option>
                      <option value="half">Half Width</option>
                      <option value="third">Third Width</option>
                    </select>
                    <button
                      onClick={() => setEditingComponent(prev => (prev === component.id ? null : component.id))}
                      className="p-1.5 text-gray-600 dark:text-gray-400 hover:text-primary"
                      title="Configure"
                      aria-pressed={isEditing}
                    >
                      <SettingsIcon size={16} />
                    </button>
                    <button
                      onClick={() => removeComponent(component.id)}
                      className="p-1.5 text-gray-600 dark:text-gray-400 hover:text-red-600"
                      title="Remove"
                    >
                      <XIcon size={16} />
                    </button>
                  </div>
                </div>
                <div className="p-4 space-y-4">
                  <ComponentPreview component={component} />
                  {isEditing && (
                    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 p-4 space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">
                          Title
                        </label>
                        <input
                          type="text"
                          value={component.title}
                          onChange={(event) => handleComponentTitleChange(component.id, event.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-lg"
                        />
                      </div>
                      <div className="space-y-3">
                        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                          Configuration
                        </p>
                        {renderConfigControls(component)}
                      </div>
                      <div className="flex justify-end">
                        <button
                          onClick={() => setEditingComponent(null)}
                          className="px-3 py-1.5 text-sm text-primary hover:text-secondary transition-colors"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Component Button */}
        {components.length === 0 && (
          <div className="text-center py-12">
            <p className="text-gray-600 dark:text-gray-400 mb-4">
              Start building your report by adding components
            </p>
          </div>
        )}
        
        <button
          onClick={() => setShowCatalog(true)}
          className="mt-4 w-full justify-center py-4 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg hover:border-primary hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
        >
          <PlusIcon size={24} className="mx-auto text-gray-400 dark:text-gray-600" />
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">Add Component</p>
        </button>
      </div>

      {/* Component Catalog Modal */}
      {showCatalog && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-3xl w-full max-h-[80vh] overflow-hidden">
            <div className="p-6 border-b border-gray-200 dark:border-gray-700">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                  Add Report Component
                </h3>
                <button
                  onClick={() => setShowCatalog(false)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <XIcon size={20} />
                </button>
              </div>
            </div>
            <div className="p-6 overflow-y-auto max-h-[60vh]">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {COMPONENT_CATALOG.map((item) => (
                  <button
                    key={item.type}
                    onClick={() => addComponent(item.type)}
                    className="flex items-start gap-4 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-left"
                  >
                    <div className="p-2 bg-white dark:bg-gray-800 rounded-lg">
                      <item.icon size={24} className="text-primary" />
                    </div>
                    <div>
                      <h4 className="font-medium text-gray-900 dark:text-white">
                        {item.name}
                      </h4>
                      <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                        {item.description}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Component preview renderer
function ComponentPreview({ component }: { component: ReportComponent }): React.JSX.Element {
  const Icon = COMPONENT_CATALOG.find(c => c.type === component.type)?.icon || FileTextIcon;
  
  return (
    <div className="flex items-center justify-center py-8 text-gray-400 dark:text-gray-600">
      <Icon size={48} />
      <p className="ml-4 text-sm">Preview will be shown when report is generated</p>
    </div>
  );
}
