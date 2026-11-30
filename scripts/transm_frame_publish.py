#!/usr/bin/env python3
"""Publish the independent empty calibration Frame using the unified release."""
import v6_frame_publish as base

base.NAME='lab-transm'
base.CARD='''      <article id="lab-transm"><div class="kind">Calibration Lab</div><h2>Lab-Transm · 校译工作台</h2>
        <p>独立空白 Frame；后续加载校译结果、校对原文和输出互译文档。当前尚未接入业务数据。</p>
        <a class="open" href="/labs/lab-transm/">进入校译工作台</a></article>
'''
if __name__=='__main__':
    base.require_workspace_io_runtime()
    base.publish(base.ROOT.parent.parent/'release')
