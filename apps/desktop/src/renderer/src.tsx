import {userFacingError} from '../../../../packages/contracts/user-error.js';
import React from 'react';
import { mountRenderer } from './renderer-root';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/api';
import { App } from './App';
import './styles.css';
class ErrorBoundary extends React.Component<{children:React.ReactNode},{error:string|null}>{state:{error:string|null}={error:null};static getDerivedStateFromError(error:Error){return{error:userFacingError(error)};}render(){if(this.state.error)return<div className="fatal-error"><h1>暂时无法打开页面</h1><p>{this.state.error}</p><button className="button" onClick={()=>window.location.reload()}>重新加载</button></div>;return this.props.children;}}
mountRenderer(<ErrorBoundary><QueryClientProvider client={queryClient}><App/></QueryClientProvider></ErrorBoundary>);
