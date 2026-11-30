#!/usr/bin/env python3
"""Publish the independent empty calibration Frame using the unified release."""
import v6_frame_publish as base

base.NAME='lab-transm'
base.CARD='''      <article id="lab-transm"><div class="kind">Calibration Lab</div><h2>Lab-Transm · 校译工作台</h2>
        <p>独立校译工作台；复用校译结果导入、翻译基础表浏览。后续校对原文与输出互译文档。</p>
        <a class="open" href="/labs/lab-transm/">进入校译工作台</a></article>
'''
if __name__=='__main__':
    base.require_workspace_io_runtime()
    base.publish(base.ROOT.parent.parent/'release')
