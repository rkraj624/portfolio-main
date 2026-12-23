import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Header from './components/Header';
import Hero from './components/Hero';
import Experience from './components/Experience';
import Projects from './components/Projects';
import Skills from './components/Skills';
import CustomSections from './components/CustomSections';
import Achievements from './components/Achievements';
import Footer from './components/Footer';
import AdminDashboard from './admin/AdminDashboard';
import TechBackground from './components/TechBackground';
import TechLoader from './components/TechLoader';
import AudioIntroduction from './components/AudioIntroduction';
import AIChatbot from './components/AIChatbot';
import ContactFeedbackSection from './components/ContactFeedbackSection';
import ThemeSwitcher, { THEMES, generateCustomTheme } from './components/ThemeSwitcher';

import { PORTFOLIO_DATA } from './data';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import './index.css';

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const [activeTheme, setActiveTheme] = useState(() => {
    try {
      return localStorage.getItem('portfolio_theme') || 'classic';
    } catch (e) { return 'classic'; }
  });
  const [customColor, setCustomColor] = useState(() => {
    try {
      return localStorage.getItem('portfolio_custom_color') || '#06b6d4';
    } catch (e) { return '#06b6d4'; }
  });
  
  // Single source of truth from src/data.js
  const [portfolioData, setPortfolioData] = useState(PORTFOLIO_DATA);

  const { personal, summary, skills, experience, keyProjects, personalProjects, achievements, education } = portfolioData;

  const currentThemeConfig = activeTheme === 'custom'
    ? generateCustomTheme(customColor)
    : (THEMES[activeTheme] || THEMES.classic);

  useEffect(() => {
    // Inject dynamic CSS variables into document root
    document.documentElement.style.setProperty('--theme-gradient', currentThemeConfig.gradientText);
    document.documentElement.style.setProperty('--bg-primary', currentThemeConfig.primaryBg);
    document.documentElement.style.setProperty('--bg-glass', currentThemeConfig.cardBg);
    document.documentElement.style.setProperty('--border-color', currentThemeConfig.cardBorder);
    document.documentElement.style.setProperty('--border-bright', currentThemeConfig.cardHoverBorder);
    document.documentElement.style.setProperty('--badge-text', currentThemeConfig.badgeText);
    document.documentElement.style.setProperty('--badge-bg', currentThemeConfig.badgeBg);
    document.documentElement.style.setProperty('--badge-border', currentThemeConfig.badgeBorder);
  }, [activeTheme, customColor]);

  const handleSelectTheme = (themeId, newHexColor) => {
    if (newHexColor) {
      setCustomColor(newHexColor);
      try {
        localStorage.setItem('portfolio_custom_color', newHexColor);
      } catch (e) {}
    }
    setActiveTheme(themeId);
    try {
      localStorage.setItem('portfolio_theme', themeId);
    } catch (e) {}
  };

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };

    window.addEventListener('scroll', handleScroll);
    window.addEventListener('popstate', handlePopState);
    
    // Track pageview metric
    try {
      fetch('/api/track-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'pageview' })
      }).catch(() => {});
    } catch (e) {}

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleUpdateData = (newData) => {
    setPortfolioData(newData);
  };

  const navigateTo = (path) => {
    window.history.pushState({}, '', path);
    setCurrentPath(path);
  };

  // Route: /dashboard
  if (currentPath === '/dashboard') {
    return (
      <AdminDashboard 
        data={portfolioData} 
        onUpdateData={handleUpdateData} 
        onClose={() => navigateTo('/')} 
      />
    );
  }

  // Default Route: /
  return (
    <div 
      className="min-h-screen text-[#f3f4f6] font-sans relative selection:bg-indigo-500 selection:text-white overflow-x-hidden transition-colors duration-700"
      style={{ backgroundColor: currentThemeConfig.primaryBg }}
    >
      
      {/* Permanent Static Ambient Glows & Interactive Tech Canvas Background */}
      <TechBackground activeTheme={activeTheme} />
      <div 
        className="fixed top-0 left-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none -z-10 transition-colors duration-700"
        style={{ backgroundColor: currentThemeConfig.glow1 }}
      />
      <div 
        className="fixed top-1/3 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none -z-10 transition-colors duration-700"
        style={{ backgroundColor: currentThemeConfig.glow2 }}
      />

      {/* Floating macOS-Style Glass Theme Dock */}
      <ThemeSwitcher currentTheme={activeTheme} customColor={customColor} onSelectTheme={handleSelectTheme} />

      {/* Intro System Boot Tech Loader with AnimatePresence */}
      <AnimatePresence mode="wait">
        {isLoading && <TechLoader key="loader" onComplete={() => setIsLoading(false)} />}
      </AnimatePresence>

      {/* Main Portfolio Content Revealed with Simultaneous Cross-Fade */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: isLoading ? 0 : 1 }}
        transition={{ duration: 1.0, ease: "easeInOut" }}
        className={isLoading ? "pointer-events-none" : ""}
      >
        {/* Main Layout Sections */}
        <Header 
          personal={personal} 
          scrolled={scrolled} 
          activeTheme={activeTheme} 
          onSelectTheme={handleSelectTheme} 
        />
        
        <main className="relative z-10">
          <Hero personal={personal} summary={summary} />
          <Experience experience={experience} />
          <Projects keyProjects={keyProjects} personalProjects={personalProjects} />
          <Skills skills={skills} />
          <CustomSections customSections={portfolioData.customSections} />
          <Achievements achievements={achievements} education={education} />
          <ContactFeedbackSection personal={personal} />
        </main>

        {/* Floating Audio Introduction Player */}
        <AudioIntroduction personal={personal} />

        {/* Floating AI Candidate Assistant Chatbot */}
        <AIChatbot />

        <Footer personal={personal} />
      </motion.div>

      {/* Vercel Web Analytics & Speed Insights */}
      <Analytics />
      <SpeedInsights />

    </div>
  );
}
