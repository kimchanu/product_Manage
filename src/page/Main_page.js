import React from 'react';
import WorkspaceLayout from '../layout/WorkspaceLayout';
import PersonalPortal from '../component/Portal/PersonalPortal';

export default function MainPage() {
  return <WorkspaceLayout title="메인" className="ws-home-page" defaultSidebarOpen={false}><PersonalPortal /></WorkspaceLayout>;
}
