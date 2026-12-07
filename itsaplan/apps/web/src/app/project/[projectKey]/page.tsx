import WorkItemsPage from '@/features/work-items/WorkItemsPage';
import TemplateHomeRedirect from '@/components/layout/TemplateHomeRedirect';

export default function Page() {
  return (
    <TemplateHomeRedirect>
      <WorkItemsPage />
    </TemplateHomeRedirect>
  );
}
