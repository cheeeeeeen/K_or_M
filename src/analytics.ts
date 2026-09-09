import './analytics.css';
import { ping } from '../server/stats-core.mjs';
document.querySelector<HTMLDivElement>('#analytics')!.textContent = '分析控制台 · ' + ping();
